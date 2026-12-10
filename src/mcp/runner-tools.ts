import path from "node:path";
import { z } from "zod";
import type { McpOptions } from "./options.js";
import { listReport, runReport } from "../runner/command-report.js";
import type { RunSamurai } from "../runner/samurai-process.js";
import {
  defineMcpTool,
  errorResult,
  textResult,
  type McpTool,
} from "./tool.js";

/** One name, or a list of them */
const oneOrMore = z.union([z.string().min(1), z.array(z.string().min(1))]);

const SELECTION = {
  grep: z
    .string()
    .min(1)
    .optional()
    .describe("Only tests whose full name contains this text"),
  file: oneOrMore
    .optional()
    .describe(
      "Only the tests of this spec file (or these files), relative to the project folder, as list_tests gives them",
    ),
  group: oneOrMore
    .optional()
    .describe("Only the tests of this group (or these groups) of the config"),
};

type Selection = {
  grep?: string | undefined;
  file?: string | string[] | undefined;
  group?: string | string[] | undefined;
};

const asList = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/** The flags of a selection, as `samurai list` and `samurai run` read them */
function selectionFlags({ grep, file, group }: Selection): string[] {
  return [
    ...(grep !== undefined ? ["--grep", grep] : []),
    ...asList(file).flatMap((name) => ["--file", name]),
    ...asList(group).flatMap((name) => ["--group", name]),
  ];
}

/** The flags of how the server was started that a run of the tests follows too */
function projectFlags(options: McpOptions): string[] {
  return [
    ...(options.environment !== undefined
      ? ["--env", options.environment]
      : []),
    ...(options.timeout !== undefined
      ? ["--timeout", String(options.timeout)]
      : []),
    ...(options.expectTimeout !== undefined
      ? ["--expect-timeout", String(options.expectTimeout)]
      : []),
  ];
}

/** The last lines of what a command wrote to stderr: why it could not start */
function failure(command: string, stderr: string, code: number | null): string {
  const lines = stderr
    .trim()
    .split("\n")
    .filter((line) => line.trim() !== "");
  const why = lines.slice(-10).join("\n");
  return `${command}(): samurai ${command === "list_tests" ? "list" : "run"} ended with code ${code ?? "killed"}${why ? `: ${why}` : ""}`;
}

interface RunnerToolsInput {
  options: McpOptions;
  runSamurai: RunSamurai;
  /** Why tests cannot run now (a browser of the server is open), or undefined when they can */
  busy(): string | undefined;
}

/** `list_tests` and `run_tests`: `samurai list --json` and `samurai run --json` in the project folder */
export function runnerTools({
  options,
  runSamurai,
  busy,
}: RunnerToolsInput): McpTool[] {
  const cwd = path.resolve(options.projectDir ?? process.cwd());

  const listTests = defineMcpTool({
    name: "list_tests",
    readOnly: true,
    description:
      "List the project's tests without running them: `tests`, each with its name, spec file, id (file::name), " +
      "and any skip/fixme/only marker, inputs and outputs (and `output`, what the specs printed while loading). " +
      "Takes the same selection as run_tests.",
    inputSchema: z.object(SELECTION),
    async execute(selection, signal) {
      const { code, stdout, stderr } = await runSamurai(
        [
          "list",
          "--json",
          ...projectFlags(options),
          ...selectionFlags(selection),
        ],
        { cwd, signal },
      );
      const listed = code === 0 ? listReport(stdout, cwd) : undefined;
      if (!listed) return errorResult(failure("list_tests", stderr, code));
      return textResult(JSON.stringify(listed, null, 2));
    },
  });

  const runTests = defineMcpTool({
    name: "run_tests",
    description:
      "Run the project's tests (all, or a selection) and answer with each test's result: passed, failed with its " +
      "error, the line it failed on and what its page looked like (as text, and files to open), or skipped. A failure " +
      "is the application's fault as often as the test's: find out which before changing either, and never remove or " +
      "loosen a check to make a test pass. Specs are read fresh from disk, so run this after writing or changing one. " +
      "Close the browser of open_browser first: the tests start their own.",
    inputSchema: z.object({
      ...SELECTION,
      browser: z
        .enum(["firefox", "chrome"])
        .optional()
        .describe("Run in this browser instead of the config's browsers"),
    }),
    async execute({ browser, ...selection }, signal) {
      const reason = busy();
      if (reason !== undefined) return errorResult(`run_tests(): ${reason}`);
      const { code, stdout, stderr } = await runSamurai(
        [
          "run",
          "--json",
          ...projectFlags(options),
          ...(options.port !== undefined
            ? ["--port", String(options.port)]
            : []),
          ...(options.headless === true ? ["--headless"] : []),
          ...(options.headless === false ? ["--no-headless"] : []),
          ...(browser !== undefined ? ["--browser", browser] : []),
          ...selectionFlags(selection),
        ],
        { cwd, signal },
      );
      if (signal.aborted) return errorResult("run_tests(): cancelled");
      const report = runReport(stdout, cwd);
      if (!report) return errorResult(failure("run_tests", stderr, code));
      // Failing tests are a result, not a failure of the tool
      return textResult(JSON.stringify(report, null, 2));
    },
  });

  return [listTests, runTests];
}
