import path from "node:path";
import { takePendingAssertions } from "../assert/expect.js";
import { Browser } from "../browser/browser.js";
import { cleanName, Evidence } from "../browser/evidence.js";
import type Page from "../browser/page.js";
import { projectDir, readConfig } from "../config/config.js";
import logger from "../logger/index.js";
import { ConnectionClosedError } from "../transport/bidi-connection.js";
import type { SupportedBrowser } from "../types/browser.js";
import type {
  RegisteredTestCase,
  TestError,
  TestDomSnapshot,
  TestFailureEvidence,
  TestFallbackEntry,
  TestSkippedStepEntry,
  TestFixtureEntry,
  TestLogEntry,
} from "../types/test.js";
import type { RunnerOptions } from "./options.js";
import { judgePageLogs, type LogsConfig } from "./page-logs-report.js";
import { DEFAULT_PORT } from "./ports.js";
import type { AllHooks } from "./all-hooks.js";
import { runWithEachHooks } from "./hooks.js";
import { isSkipSignal, staticSkip, type SkipSignal } from "./skip.js";
import type { PreparedRun } from "./prepare-run.js";
import type { TestEndExtras, TestSink } from "./reporter.js";
import { beginFallbackLog, endFallbackLog } from "../locator/fallback-log.js";
import { fallbackEntries } from "./test-fallbacks.js";
import { skippedSteps } from "./skipped-steps.js";
import {
  captureFailure,
  captureFailureDom,
  readDomSnapshotSettings,
} from "./failure-evidence.js";
import { runOutput } from "./output.js";
import { reportSteps, TestSteps } from "./test-steps.js";
import { reportsLines, watchLines } from "./step-lines.js";
import { testDirOf } from "./test-dir.js";
import { toTestError } from "./test-error.js";
import { runInTestScope, TestInfoImpl } from "./test-info.js";
import { applyDeclaredMarks, judgeExpectation } from "./test-annotations.js";
import { TestTimeout } from "./test-timeout.js";
import { ioOfAttempt, missingOutputs } from "./test-io.js";
import { buildTestFixtures } from "./fixtures.js";
import type { FixtureLayers } from "./fixture-defs.js";
import { FixtureScope } from "./fixture-scope.js";
import type { WorkerFixtures } from "./fixture-worker.js";
import { RequestFixture } from "./request-fixture.js";
import { effectiveUse } from "./use-options.js";
import { effectiveFixtureUse } from "./fixture-use.js";
import { beginOutputs, endOutputs } from "../wait/output-sink.js";

type Logs = { logs?: TestLogEntry[]; logsDropped?: number };

/**
 * The state of one test run. A test ends once, whichever of finishing, failing, timing out, an abort or a
 * closed browser comes first: that one is reported and the rest are ignored.
 */
class TestOutcome {
  /** The test has been reported: later calls to `finish` do nothing */
  private ended = false;
  /** The runner itself is closing the browser: its exit is expected and is not a failure */
  public closing = false;
  /** A person closed the browser, or it crashed, while the test ran */
  public browserClosed = false;
  /** The named screenshots of the test, listed in its report entry */
  public evidence: Evidence | undefined;
  /** The test's inputs and outputs, as its report entry lists them when it ends */
  public io: () => TestEndExtras = () => ({});
  /** What the page looked like when the test failed, when the run keeps that */
  public failure: TestFailureEvidence | undefined;
  /** The page as a DOM snapshot when the test failed, unless the run keeps none */
  public dom: TestDomSnapshot | undefined;
  /** The steps whose locator needed a fallback */
  public fallbacks: TestFallbackEntry[] | undefined;
  /** The steps the spec limits to other browsers */
  public skippedSteps: TestSkippedStepEntry[] | undefined;
  /** The test's info: its attachments and annotations are listed in the report entry */
  public info: TestInfoImpl | undefined;
  /** The fixtures the test set up, as they stand when it ends */
  public fixtures: () => TestFixtureEntry[] = () => [];
  /** The steps of the test, when the step codec reads it */
  public steps: TestSteps | undefined;
  /** The body failed or ran out of time, at the step it was at; the stack of what failed it */
  public bodyFailed = false;
  public bodyStack: string | undefined;
  public page: () => Page | undefined = () => undefined;

  /** The step the body failed at, when it failed at one */
  public failedAt(): number | undefined {
    return this.bodyFailed
      ? this.steps?.failingStep(this.bodyStack)
      : undefined;
  }

  constructor(
    private readonly reporter: TestSink,
    private readonly test: RegisteredTestCase,
    private readonly browser: SupportedBrowser,
  ) {}

  public get isEnded(): boolean {
    return this.ended;
  }

  /** The test skipped itself (`test.skip(condition)`): reported as skipped, not as a failure */
  public skip(signal: SkipSignal): void {
    if (this.ended) return;
    this.ended = true;
    this.reporter.onTestSkipped(this.test, this.browser, {
      annotation: signal.annotation,
      reason: signal.reason,
    });
  }

  /** The test body ended by itself: a test expected to fail is passed by a failure and failed by a pass */
  public async conclude(error?: TestError, logs?: Logs): Promise<void> {
    const judged = judgeExpectation(this.info, error);
    await this.steps?.settle(judged !== undefined, this.failedAt());
    this.finish(judged, logs);
  }

  public finish(error?: TestError, logs?: Logs): void {
    if (this.ended) return;
    this.ended = true;
    const extras = this.info?.reportExtras();
    this.reporter.onTestEnd(this.test, this.browser, error, {
      ...logs,
      screenshots: this.evidence?.screenshots,
      evidence: this.failure,
      ...reportSteps(this.steps, this.dom, {
        bodyFailed: this.bodyFailed,
        stack: this.bodyStack,
        skippedSteps: this.skippedSteps,
        fallbacks: this.fallbacks,
        groups: extras?.steps,
      }),
      ...(this.fallbacks && { fallbacks: this.fallbacks }),
      ...(this.skippedSteps && { skippedSteps: this.skippedSteps }),
      ...extras,
      ...this.io(),
      fixtures: this.fixtures(),
    });
  }
}

/** What a worker gives its tests that the main process does not: its own port and profile, and its number */
export interface WorkerResources {
  /** The browser's debugging port. @default `options.port`, else DEFAULT_PORT */
  port?: number;
  /** The browser's profile folder. @default the browser's own */
  profileDir?: string;
  /** The `workerIndex` fixture. @default 0 */
  workerIndex?: number;
  /** Which attempt this is, counting from 0: screenshots of a retry go to a `retry-<n>` folder of their own. @default 0 */
  attempt?: number;
  /** The `beforeAll` / `afterAll` hooks of this worker: kept across tests, closed when the worker is done */
  allHooks?: AllHooks;
  /** The worker-scoped fixtures of this worker: kept across tests, closed when the worker is done */
  workerFixtures?: WorkerFixtures;
}

/** Runs one test in one browser and reports it: launch, run the body, judge the page's logs, close the browser */
export async function runOneTest(
  test: RegisteredTestCase,
  browserName: SupportedBrowser,
  run: PreparedRun,
  options: RunnerOptions,
  srcDir: string,
  reporter: TestSink,
  resources: WorkerResources = {},
): Promise<void> {
  // A test marked skip or fixme never runs, whoever asked for it (a flow's test node, a worker)
  const marked = staticSkip(test);
  if (marked) {
    reporter.onTestSkipped(test, browserName, marked);
    return;
  }
  logger.verbose("Starting test: %s in %s", test.name, browserName);
  reporter.onTestStart(test, browserName);
  const outcome = new TestOutcome(reporter, test, browserName);
  outcome.skippedSteps = await skippedSteps(test, browserName);
  const domSettings = await readDomSnapshotSettings();
  const { settings } = run;
  const timeout = settings.timeout;
  const { resultDir } = runOutput(options, projectDir());

  let browser: Browser | undefined;
  let page: Page | undefined;
  let customFixtures: FixtureScope | undefined;
  let requestFixture: RequestFixture | undefined;
  let onRunAborted: (() => void) | undefined;
  const timeoutController = new AbortController();
  let browserGone: () => void = () => {};
  let testFolder = "";
  let unwatch: (() => void) | undefined;
  let stopSteps: (() => void) | undefined;
  outcome.page = () => page;
  outcome.steps = await TestSteps.open(
    test,
    domSettings,
    (step, total) => reporter.onTestStep?.(test, browserName, step, total),
    outcome.page,
  );
  const keepFailure = async () => {
    outcome.failure = await captureFailure(page, resultDir, testFolder);
    outcome.dom = await captureFailureDom(
      page,
      domSettings,
      resultDir,
      testFolder,
    );
  };

  let testTimeout: TestTimeout | undefined;
  /** Resolves when the time is up or the run is aborted; the test is reported failed then */
  const limit = new Promise<void>((resolve) => {
    // The test can change its own limit (`test.setTimeout`, `test.slow`): the message names the one in force
    testTimeout = new TestTimeout(timeout, () => {
      const end = () => {
        outcome.finish({
          message: `Test timed out after ${(testTimeout?.ms ?? timeout) / 1000} seconds`,
          type: "timeout",
        });
        timeoutController.abort(new Error("Test timed out"));
        resolve();
      };
      outcome.bodyFailed = true;
      void keepFailure()
        .then(() => outcome.steps?.settle(true, outcome.failedAt()))
        .then(end);
    });
    testTimeout.start();
    onRunAborted = () => {
      if (timeoutController.signal.aborted) return;
      outcome.finish({ message: "Run aborted", type: "error" });
      timeoutController.abort(new Error("Run aborted"));
      resolve();
    };
    options.signal?.addEventListener("abort", onRunAborted, { once: true });
  });

  /** Resolves when the browser exits on its own while the test runs */
  const gone = new Promise<void>((resolve) => (browserGone = resolve));

  /** Launches the browser, runs the test body and reports how it went */
  const runBody = async (): Promise<void> => {
    try {
      // The `beforeAll` hooks come first, before a browser exists
      await resources.allHooks?.ensure(test, browserName);
      const use = await effectiveUse(test);
      const fixtureUse = test.extension
        ? await effectiveFixtureUse(test)
        : undefined;
      const launched = await Browser.launch(
        browserName,
        {
          port: resources.port ?? options.port ?? DEFAULT_PORT,
          ...(resources.profileDir && { profileDir: resources.profileDir }),
          headless: options.headless ?? settings.headless,
          use,
        },
        timeoutController.signal,
      );
      browser = launched.browser;
      // A person closing the window, or the browser crashing: end the test now instead of waiting for a
      // command to time out
      void launched.browser.exited.then(() => {
        if (outcome.isEnded || outcome.closing) return;
        outcome.browserClosed = true;
        outcome.finish({
          message: "The browser was closed while the test was running",
          type: "error",
        });
        timeoutController.abort(new Error("Browser closed"));
        browserGone();
      });
      page = launched.page;
      // An empty `use` leaves the browser exactly as it was: no applier, nothing sent
      const applied =
        Object.keys(use).length > 0
          ? await launched.browser.setUse(use, projectDir(), settings.baseURL)
          : undefined;
      testFolder = `${browserName}${test.group === undefined ? "" : `/${cleanName(test.group)}`}/${testDirOf(test, srcDir)}${resources.attempt ? `/retry-${resources.attempt}` : ""}`;
      outcome.evidence = new Evidence(resultDir, testFolder);
      launched.page.setEvidence(outcome.evidence);
      const info = new TestInfoImpl({
        test,
        browserName,
        workerIndex: resources.workerIndex ?? 0,
        retry: resources.attempt ?? 0,
        settings: { baseURL: settings.baseURL, timeout },
        ...(testTimeout && { timeout: testTimeout }),
        resultDir,
        outputDir: path.join(
          resultDir,
          "attachments",
          ...testFolder.split("/"),
        ),
      });
      outcome.info = info;
      applyDeclaredMarks(info, test);
      requestFixture = new RequestFixture(settings.baseURL, use);
      const built = buildTestFixtures({
        request: requestFixture,
        info,
        launched,
        browserName,
        workerIndex: resources.workerIndex ?? 0,
        run,
        test,
        options,
        sink,
        device: {
          isMobile: applied?.isMobile ?? false,
          hasTouch: applied?.hasTouch ?? false,
        },
      });
      // A test written with `test.extend()` gets its custom fixtures set up on demand, and torn down below
      const custom = test.extension
        ? new FixtureScope(test.extension as FixtureLayers, built, {
            ...fixtureUse,
            environment: settings.environment,
            ...(resources.workerFixtures && {
              workers: resources.workerFixtures,
            }),
          })
        : undefined;
      customFixtures = custom;
      if (custom) outcome.fixtures = () => custom.report();
      const fixtures = custom?.fixtures ?? built;
      let failure: unknown;
      let failed = false;
      try {
        beginFallbackLog();
        stopSteps = outcome.steps?.watch(resultDir, testFolder);
        if (reportsLines())
          unwatch = watchLines(test.file, (line) =>
            options.onEvent?.({
              type: "test-line",
              name: test.name,
              file: test.file,
              browser: browserName,
              line,
            }),
          );
        await runInTestScope({ info, fixtures }, () =>
          runWithEachHooks(
            test.suite,
            fixtures,
            timeoutController.signal,
            async () => {
              await custom?.prepare(test.function);
              return test.function(fixtures);
            },
            (error) => info.bodyDone(error),
            custom,
          ),
        );
      } catch (err) {
        failure = err;
        failed = true;
        outcome.bodyFailed = !isSkipSignal(err);
        outcome.bodyStack = err instanceof Error ? err.stack : undefined;
        if (!isSkipSignal(err) && !timeoutController.signal.aborted)
          await keepFailure();
      }
      outcome.fallbacks = await fallbackEntries(page, test, endFallbackLog());
      const cleanup = await custom?.teardown(timeout);
      if (cleanup && (!failed || isSkipSignal(failure))) throw cleanup;
      if (failed) throw failure;
      // Already reported as timed out
      if (timeoutController.signal.aborted) return;
      const unawaited = takePendingAssertions();
      if (unawaited.length > 0) {
        await outcome.conclude(
          {
            message: unawaited
              .map((label) => `${label} was not awaited`)
              .join("\n"),
            type: "assertion",
          },
          await judgeLogs(page, true),
        );
        return;
      }
      // Checked only after a pass: a test that failed first reports its own failure
      const missing = missingOutputs(test.outputs, sink);
      if (missing) {
        await outcome.conclude(missing, await judgeLogs(page, true));
        return;
      }
      const verdict = await judgeLogs(page, false);
      await outcome.conclude(verdict.error, verdict);
    } catch (err) {
      if (timeoutController.signal.aborted) return;
      if (isSkipSignal(err)) return outcome.skip(err);
      const closed =
        outcome.browserClosed || err instanceof ConnectionClosedError;
      const error = closed
        ? {
            message: "The browser was closed while the test was running",
            type: "error" as const,
          }
        : toTestError(err);
      const logs = await judgeLogs(page, true);
      if (closed) outcome.finish(error, logs);
      else await outcome.conclude(error, logs);
    }
  };

  // Open for this attempt only: whatever a capture still saves after the attempt ended is ignored
  const sink = beginOutputs(test.outputs ?? []);
  outcome.io = () => ioOfAttempt(test, options.inputs, sink);
  try {
    await Promise.race([limit, gone, runBody()]);
  } finally {
    // A test cut short (timeout, abort) did not get to its own cleanup: its fixtures are torn down before the browser
    unwatch?.();
    stopSteps?.();
    const late = await customFixtures?.teardown(timeout);
    if (late) logger.debug("A fixture failed after the test ended", { late });
    await requestFixture?.dispose();
    endOutputs();
  }

  testTimeout?.stop();
  if (onRunAborted) options.signal?.removeEventListener("abort", onRunAborted);
  takePendingAssertions();
  logger.verbose("Closing browser for test: %s", test.name);
  outcome.closing = true;
  await browser?.close();
}

/** Reads the page's log once the test body is done and applies config `logs` (see judgePageLogs) */
async function judgeLogs(page: Page | undefined, testFailed: boolean) {
  if (!page) return {};
  try {
    // Events and command replies share one ordered connection: after this, everything logged so far is in
    await page.syncLogs();
  } catch (err) {
    logger.debug("Could not sync the page's logs", { err });
  }
  let config: LogsConfig | undefined;
  try {
    config = await readConfig("logs");
  } catch (err) {
    logger.debug("Could not read logs config, using defaults", { err });
  }
  return judgePageLogs({
    config,
    entries: page.getLogs(),
    errors: page.pageErrors(),
    dropped: page.logsDropped,
    testFailed,
    allowPageErrors: page.pageErrorsAllowed,
    routeErrors: page.routeErrors(),
  });
}
