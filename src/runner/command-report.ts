import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  TestError,
  TestFailureEvidence,
  TestLogEntry,
} from "../types/test.js";
import type { RunEvent } from "./reporter.js";
import { toPosix } from "./groups.js";

/** One test of a run as `run_tests` reports it */
interface ReportedTest {
  name: string;
  file: string;
  browser: string;
  group?: string;
  status: string;
  durationMs?: number;
  /** The attempt this result is from, when the test was run again after a failure (1 is the first run again) */
  retry?: number;
  /** It passed after a failed attempt */
  flaky?: true;
  /** It failed, and it is in the project's quarantine (`samurai.quarantine.json`): the run does not fail for it */
  quarantined?: true;
  error?: {
    message: string;
    type: string;
    expected?: unknown;
    actual?: unknown;
    /** The line of the project it failed on, such as `tests/login.spec.ts:12:9` */
    at?: string;
  };
  /** What the failed test's page looked like */
  page?: {
    /** The page as text, only of the first failures */
    text?: string;
    /** The files with all of it, relative to the project folder */
    textFile: string;
    screenshotFile?: string;
  };
  /** The errors the page logged, the last ones when there are many */
  pageErrors?: string[];
  /** The errors of the attempts before this one, when the test is run again after a failure */
  previousErrors?: string[];
}

/** What `run_tests` answers: the verdict, the counts, each test with its error, and what the specs printed */
export interface RunReport {
  status: "passed" | "failed";
  passed: number;
  /** Failures that fail the run: the quarantined ones are counted apart */
  failed: number;
  /** Failures of quarantined tests; absent when there are none */
  quarantined?: number;
  skipped: number;
  durationMs: number;
  tests: ReportedTest[];
  /** Lines the run printed that are not its events (a spec's `console.log`), the last ones when there are many */
  output?: string[];
}

/** A spec file as the tools take it: relative to the project folder, with forward slashes */
const projectFile = (projectDir: string, file: string) =>
  toPosix(path.relative(projectDir, file));

/** The most lines of a spec's own output a report carries */
const MAX_OUTPUT = 50;

/** The most errors a page logged that one test's report carries */
const MAX_PAGE_ERRORS = 10;
/** The failures whose page is in the report itself, and how much of each */
const MAX_PAGES = 3;
const MAX_PAGE_CHARS = 6000;

/** Reads a file the run wrote, undefined when it is not there */
export type ReadText = (file: string) => string | undefined;

const readText: ReadText = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

/** The first place in the project's own code a stack names, relative to the project folder */
function placeOf(stack: unknown, projectDir: string): string | undefined {
  if (typeof stack !== "string") return undefined;
  for (const line of stack.split("\n")) {
    const found = /\(?((?:file:\/\/)?\/?[^()\s][^()]*):(\d+):(\d+)\)?\s*$/.exec(
      line.replace(/^\s*at (?:async )?/, ""),
    );
    if (!found) continue;
    let file = found[1]!;
    if (file.startsWith("file:")) file = fileURLToPath(file);
    const relative = projectFile(projectDir, file);
    if (!relative.startsWith("..") && !relative.includes("node_modules/"))
      return `${relative}:${found[2]}:${found[3]}`;
  }
  return undefined;
}

/** Puts the text of the first failed pages into the report: enough to see what went wrong without another call */
function withPages(
  tests: ReportedTest[],
  projectDir: string,
  read: ReadText,
): ReportedTest[] {
  let left = MAX_PAGES;
  return tests.map((test) => {
    if (!test.page || left <= 0) return test;
    const text = read(path.join(projectDir, test.page.textFile));
    if (text === undefined) return test;
    left--;
    const shown =
      text.length > MAX_PAGE_CHARS
        ? `${text.slice(0, MAX_PAGE_CHARS)}\n… [the rest is in ${test.page.textFile}]`
        : text;
    return { ...test, page: { text: shown, ...test.page } };
  });
}

function isEvent(value: unknown): value is RunEvent {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

/** The events of `samurai run --json` (one JSON object a line), and the other lines it printed */
export function splitRunOutput(stdout: string): {
  events: RunEvent[];
  output: string[];
} {
  const events: RunEvent[] = [];
  const output: string[] = [];
  for (const line of stdout.split("\n")) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      parsed = undefined;
    }
    if (isEvent(parsed)) events.push(parsed);
    else output.push(line);
  }
  return { events, output };
}

function reported(
  event: Extract<RunEvent, { type: "test-end" }>,
  projectDir: string,
): ReportedTest {
  const result = event.result as unknown as Record<string, unknown>;
  const status = String(result["status"]);
  const duration = result["duration"];
  const retry = result["retry"];
  const at = placeOf(result["stack"], projectDir);
  const evidence = result["evidence"] as TestFailureEvidence | undefined;
  const pageErrors = ((result["logs"] ?? []) as TestLogEntry[])
    .filter(({ level }) => level === "error")
    .map(({ text }) => text)
    .slice(-MAX_PAGE_ERRORS);
  const previous = (result["previousAttempts"] ?? []) as TestError[];
  return {
    name: event.name,
    file: projectFile(projectDir, event.file),
    browser: event.browser,
    ...(event.group !== undefined && { group: event.group }),
    status: status === "success" ? "passed" : status,
    ...(typeof duration === "number" && { durationMs: duration }),
    ...(typeof retry === "number" && { retry }),
    ...(result["flaky"] === true && { flaky: true as const }),
    ...(result["quarantined"] === true && { quarantined: true as const }),
    ...(status === "failed" && {
      error: {
        message: String(result["message"] ?? ""),
        type: String(result["type"] ?? "error"),
        ...(result["expected"] !== undefined && {
          expected: result["expected"],
        }),
        ...(result["actual"] !== undefined && { actual: result["actual"] }),
        ...(at !== undefined && { at }),
      },
      ...(evidence && {
        page: {
          textFile: `result/${evidence.page}`,
          ...(evidence.screenshot && {
            screenshotFile: `result/${evidence.screenshot}`,
          }),
        },
      }),
      ...(pageErrors.length > 0 && { pageErrors }),
    }),
    ...(previous.length > 0 && {
      previousErrors: previous.map(({ message }) => message),
    }),
  };
}

/** The report of a run from its events; undefined when the run never ended (it could not start) */
export function runReport(
  stdout: string,
  projectDir: string,
  read: ReadText = readText,
): RunReport | undefined {
  const { events, output } = splitRunOutput(stdout);
  const end = events.find((event) => event.type === "run-end");
  if (!end) return undefined;
  const tests = events.flatMap((event) =>
    event.type === "test-end" ? [reported(event, projectDir)] : [],
  );
  const count = (status: string) =>
    tests.filter((test) => test.status === status && !test.quarantined).length;
  const quarantined = tests.filter((test) => test.quarantined).length;
  return {
    status: end.summary.status === "success" ? "passed" : "failed",
    passed: count("passed"),
    failed: count("failed"),
    ...(quarantined > 0 && { quarantined }),
    skipped: count("skipped"),
    durationMs: end.summary.duration,
    tests: withPages(tests, projectDir, read),
    ...(output.length > 0 && { output: output.slice(-MAX_OUTPUT) }),
  };
}

/**
 * What `samurai list --json` printed: its one array (the last thing it prints) and the lines before it (a spec's
 * own output while it was imported). Undefined when there is no array to read
 */
export function listReport(
  stdout: string,
  projectDir: string,
): { tests: unknown[]; output?: string[] } | undefined {
  const text = stdout.trimEnd();
  const start = text.startsWith("[") ? 0 : text.lastIndexOf("\n[") + 1;
  if (start === 0 && !text.startsWith("[")) return undefined;
  let tests: unknown;
  try {
    tests = JSON.parse(text.slice(start));
  } catch {
    return undefined;
  }
  if (!Array.isArray(tests)) return undefined;
  const output = text
    .slice(0, start)
    .split("\n")
    .filter((line) => line.trim() !== "");
  return {
    tests: tests.map((test) => listedTest(test, projectDir)),
    ...(output.length > 0 && { output: output.slice(-MAX_OUTPUT) }),
  };
}

/** A listed test with its spec file relative to the project folder; `relativeFile` (relative to srcDir) is left out */
function listedTest(test: unknown, projectDir: string): unknown {
  if (typeof test !== "object" || test === null) return test;
  const { relativeFile: _relativeFile, ...rest } = test as Record<
    string,
    unknown
  >;
  return typeof rest["file"] === "string"
    ? { ...rest, file: projectFile(projectDir, rest["file"]) }
    : rest;
}
