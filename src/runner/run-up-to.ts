import { fixtureLayersOf } from "./project-fixtures.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { takePendingAssertions } from "../assert/expect.js";
import type { Browser } from "../browser/browser.js";
import { Evidence } from "../browser/evidence.js";
import type Page from "../browser/page.js";
import { projectDir } from "../config/config.js";
import logger from "../logger/index.js";
import { parseSpec } from "../steps/parse.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { RegisteredTestCase } from "../types/test.js";
import { beginOutputs, endOutputs } from "../wait/output-sink.js";
import { AllHooks } from "./all-hooks.js";
import { FixtureScope } from "./fixture-scope.js";
import { effectiveFixtureUse } from "./fixture-use.js";
import { allHookFixtures, buildTestFixtures } from "./fixtures.js";
import { runWithEachHooks } from "./hooks.js";
import type { PreparedRun } from "./prepare-run.js";
import { RequestFixture } from "./request-fixture.js";
import { loadSpecs } from "./select.js";
import { isSkipSignal } from "./skip.js";
import { watchLines } from "./step-lines.js";
import { runInTestScope, TestInfoImpl } from "./test-info.js";
import { effectiveUse } from "./use-options.js";

export interface RunUpToInput {
  /** The spec file, absolute, and what is in it */
  file: string;
  source: string;
  /** Full name of the test, and its index in the file */
  testName: string;
  testIndex: number;
  /** How many of its steps to run */
  at: number;
  /** An open page, on which nothing of the test has happened yet */
  page: Page;
  browser: Browser;
  browserName: SupportedBrowser;
  run: PreparedRun;
  signal: AbortSignal;
  /** The line of the spec the test gets to */
  onLine?(line: number): void;
}

/** The first steps of a test failed; `line` is the line of the spec, when the error names one */
export class RunUpToError extends Error {
  constructor(
    cause: unknown,
    public readonly line: number | undefined,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

/** A test that ran up to a step and waits there */
export interface HeldTest {
  /** Whether the test starts from a saved session (`use.storageState`) */
  signedIn: boolean;
  /** Lets the test end: its `afterEach` hooks and its fixtures. Returns the first error of them; never throws */
  teardown(): Promise<Error | undefined>;
}

/** The spec with the steps of the test from `at` on taken out: the lines before them stay where they are */
function cutSource({ source, testIndex, at }: RunUpToInput): string {
  const steps = parseSpec(source)[testIndex]?.steps ?? [];
  const first = steps[at];
  const last = steps[steps.length - 1];
  return first && last
    ? source.slice(0, first.start) + source.slice(last.end)
    : source;
}

/** Imports the cut spec from a file beside the real one, so that its imports work, and gives the test and that file */
async function loadCut(
  input: RunUpToInput,
): Promise<{ test: RegisteredTestCase; file: string }> {
  const unique = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const file = path.join(
    path.dirname(input.file),
    `.samurai-${unique}.spec.ts`,
  );
  await writeFile(file, cutSource(input));
  try {
    const { all } = await loadSpecs([file]);
    const test = all.find(({ name }) => name === input.testName);
    if (!test)
      throw new Error(
        `the spec file does not register a test with the name "${input.testName}"`,
      );
    return { test, file };
  } finally {
    await rm(file, { force: true });
  }
}

/** The line of `file` the error was thrown from */
function lineOf(error: unknown, file: string): number | undefined {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  const at = stack.indexOf(`${file}:`);
  const line = Number.parseInt(stack.slice(at + file.length + 1), 10);
  return at >= 0 && line > 0 ? line : undefined;
}

/**
 * Runs the first `at` steps of a test for real, on a page that is open: its own code, with its hooks, its `use`
 * options and its fixtures, as in a run. Then the test waits, so what its fixtures hold stays there, until `teardown`.
 * Throws a `RunUpToError` when a step fails, after the test was taken down.
 */
export async function runUpTo(input: RunUpToInput): Promise<HeldTest> {
  const { page, browser, browserName, run, signal } = input;
  const { settings } = run;
  const { test, file } = await loadCut(input);
  const use = await effectiveUse(test);
  const resultDir = await mkdtemp(path.join(os.tmpdir(), "samurai-replay-"));
  const hooks = new AllHooks({
    timeout: settings.timeout,
    fixtures: (name) => allHookFixtures(run, name),
  });
  const request = new RequestFixture(settings.baseURL, use);
  const ended = new AbortController();
  let custom: FixtureScope | undefined;
  let whole: Promise<void> = Promise.resolve();
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));

  const teardown = async (): Promise<Error | undefined> => {
    release();
    let timer: NodeJS.Timeout | undefined;
    const tooLong = new Promise<void>((resolve) => {
      // What was cut short may never end by itself
      timer = setTimeout(
        resolve,
        ended.signal.aborted ? 2000 : settings.timeout,
      );
    });
    let error: Error | undefined;
    await Promise.race([
      whole.catch((late: Error) => {
        error = late;
      }),
      tooLong,
    ]);
    clearTimeout(timer);
    error = (await custom?.teardown(settings.timeout)) ?? error;
    error = (await hooks.closeAll())[0] ?? error;
    await request.dispose().catch(() => undefined);
    endOutputs();
    takePendingAssertions();
    page.setEvidence(undefined);
    await rm(resultDir, { recursive: true, force: true }).catch(
      () => undefined,
    );
    return error;
  };

  let unwatch: (() => void) | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stop: (() => void) | undefined;
  try {
    await hooks.ensure(test, browserName);
    const applied =
      Object.keys(use).length > 0
        ? await browser.setUse(use, projectDir(), settings.baseURL)
        : undefined;
    page.setEvidence(new Evidence(resultDir, "replay"));
    const info = new TestInfoImpl({
      test,
      browserName,
      workerIndex: 0,
      retry: 0,
      settings: { baseURL: settings.baseURL, timeout: settings.timeout },
      resultDir,
      outputDir: path.join(resultDir, "attachments"),
    });
    const built = buildTestFixtures({
      launched: { page, browser },
      browserName,
      workerIndex: 0,
      run,
      test,
      options: {},
      sink: beginOutputs(test.outputs ?? []),
      info,
      request,
      device: {
        isMobile: applied?.isMobile ?? false,
        hasTouch: applied?.hasTouch ?? false,
      },
    });
    const layers = fixtureLayersOf(test);
    if (layers)
      custom = new FixtureScope(layers, built, {
        ...(await effectiveFixtureUse(test)),
        environment: settings.environment,
      });
    const fixtures = custom?.fixtures ?? built;
    if (input.onLine) unwatch = watchLines(file, input.onLine);
    const reached = new Promise<void>((resolve, reject) => {
      whole = runInTestScope({ info, fixtures }, () =>
        runWithEachHooks(
          test.suite,
          fixtures,
          ended.signal,
          async () => {
            await custom?.prepare(test.function);
            await test.function(fixtures);
            resolve();
            await released;
          },
          undefined,
          custom,
        ),
      );
      whole.then(resolve, reject);
      timer = setTimeout(
        () => reject(new Error(`timed out after ${settings.timeout / 1000} s`)),
        settings.timeout,
      );
      stop = () => reject(new Error("stopped"));
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
    });
    await reached;
  } catch (error) {
    // A test that is cut short does not get to its own `afterEach` hooks, as in a run
    ended.abort();
    const late = await teardown();
    if (late && late !== error)
      logger.debug("The test failed again after it failed", { late });
    throw new RunUpToError(
      isSkipSignal(error) ? new Error("the test skipped itself") : error,
      lineOf(error, file),
    );
  } finally {
    clearTimeout(timer);
    if (stop) signal.removeEventListener("abort", stop);
    unwatch?.();
  }
  return { signedIn: use.storageState !== undefined, teardown };
}
