import path from "node:path";
import type { RunEvent } from "../runner/reporter.js";
import { toPosix } from "../runner/groups.js";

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
  error?: {
    message: string;
    type: string;
    expected?: unknown;
    actual?: unknown;
  };
}

/** What `run_tests` answers: the verdict, the counts, each test with its error, and what the specs printed */
export interface RunReport {
  status: "passed" | "failed";
  passed: number;
  failed: number;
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
  return {
    name: event.name,
    file: projectFile(projectDir, event.file),
    browser: event.browser,
    ...(event.group !== undefined && { group: event.group }),
    status: status === "success" ? "passed" : status,
    ...(typeof duration === "number" && { durationMs: duration }),
    ...(typeof retry === "number" && { retry }),
    ...(result["flaky"] === true && { flaky: true as const }),
    ...(status === "failed" && {
      error: {
        message: String(result["message"] ?? ""),
        type: String(result["type"] ?? "error"),
        ...(result["expected"] !== undefined && {
          expected: result["expected"],
        }),
        ...(result["actual"] !== undefined && { actual: result["actual"] }),
      },
    }),
  };
}

/** The report of a run from its events; undefined when the run never ended (it could not start) */
export function runReport(
  stdout: string,
  projectDir: string,
): RunReport | undefined {
  const { events, output } = splitRunOutput(stdout);
  const end = events.find((event) => event.type === "run-end");
  if (!end) return undefined;
  const tests = events.flatMap((event) =>
    event.type === "test-end" ? [reported(event, projectDir)] : [],
  );
  const count = (status: string) =>
    tests.filter((test) => test.status === status).length;
  return {
    status: end.summary.status === "success" ? "passed" : "failed",
    passed: count("passed"),
    failed: count("failed"),
    skipped: count("skipped"),
    durationMs: end.summary.duration,
    tests,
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
