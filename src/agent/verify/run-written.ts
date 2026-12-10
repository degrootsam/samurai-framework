import path from "node:path";
import { browsersDir, projectDir } from "../../config/config.js";
import { runReport } from "../../runner/command-report.js";
import type { RunSamurai } from "../../runner/samurai-process.js";
import type { SupportedBrowser } from "../../types/browser.js";

/** How a run of the written test went; `at` is the line of the spec it failed on, `page` the page at that moment */
export type WrittenRun =
  | { status: "passed" }
  | { status: "failed"; error: string; line?: number; page?: string }
  | { status: "not-run"; error: string };

export interface RunWrittenOptions {
  run: RunSamurai;
  /** The spec file, absolute */
  file: string;
  testName: string;
  browser: SupportedBrowser;
  /** Not the port of the agent's own browser, which stays open */
  port: number;
  environment: string | undefined;
  signal: AbortSignal;
  headless: boolean;
  /** Called with the line of the spec the test gets to */
  onLine(line: number): void;
}

/** The last lines of what the command wrote to stderr: why it could not start */
const lastLines = (text: string) =>
  text.trim().split("\n").slice(-5).join("\n").trim();

/** The line of the spec a `test-line` event names, undefined for anything else the command prints */
function lineOf(text: string): number | undefined {
  if (!text.startsWith('{"type":"test-line"')) return undefined;
  try {
    return (JSON.parse(text) as { line?: number }).line;
  } catch {
    return undefined;
  }
}

/** Runs one test of a spec once, in a browser and a profile of its own, in a process of its own */
export async function runWritten({
  run,
  file,
  testName,
  browser,
  port,
  environment,
  signal,
  headless,
  onLine,
}: RunWrittenOptions): Promise<WrittenRun> {
  const cwd = projectDir();
  const { code, stdout, stderr } = await run(
    [
      "run",
      "--json",
      headless ? "--headless" : "--no-headless",
      "--workers",
      "1",
      "--retries",
      "0",
      "--browser",
      browser,
      "--port",
      String(port),
      ...(environment !== undefined ? ["--env", environment] : []),
      "--file",
      file,
      "--grep",
      testName,
    ],
    {
      cwd,
      signal,
      env: {
        SAMURAI_DATA_DIR: path.join(browsersDir(), "verify"),
        SAMURAI_STEP_LINES: "1",
      },
      onLine: (text) => {
        const line = lineOf(text);
        if (line !== undefined) onLine(line);
      },
    },
  );
  signal.throwIfAborted();
  const report = runReport(stdout, cwd);
  const test = report?.tests.find(({ name }) => name === testName);
  if (!test)
    return {
      status: "not-run",
      error:
        lastLines(stderr) ||
        `samurai run ended with code ${code ?? "killed"} and ran no test`,
    };
  if (test.status === "passed") return { status: "passed" };
  if (test.status !== "failed" || !test.error)
    return { status: "not-run", error: `the test was ${test.status}` };
  const line = Number(/:(\d+):\d+$/.exec(test.error.at ?? "")?.[1]);
  return {
    status: "failed",
    error: test.error.message,
    ...(line > 0 && { line }),
    ...(test.page?.text !== undefined && { page: test.page.text }),
  };
}
