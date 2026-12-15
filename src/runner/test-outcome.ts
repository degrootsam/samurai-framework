import type { Evidence } from "../browser/evidence.js";
import type Page from "../browser/page.js";
import type { SupportedBrowser } from "../types/browser.js";
import type {
  RegisteredTestCase,
  TestDomSnapshot,
  TestError,
  TestFailureEvidence,
  TestFallbackEntry,
  TestFixtureEntry,
  TestLogEntry,
  TestSkippedStepEntry,
} from "../types/test.js";
import type { TestEndExtras, TestSink } from "./reporter.js";
import type { SkipSignal } from "./skip.js";
import { judgeExpectation } from "./test-annotations.js";
import type { TestInfoImpl } from "./test-info.js";
import { reportSteps, type TestSteps } from "./test-steps.js";

export type Logs = { logs?: TestLogEntry[]; logsDropped?: number };

/**
 * The state of one test run. A test ends once, whichever of finishing, failing, timing out, an abort or a
 * closed browser comes first: that one is reported and the rest are ignored.
 */
export class TestOutcome {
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
