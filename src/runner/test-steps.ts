import { readFile } from "node:fs/promises";
import type Page from "../browser/page.js";
import {
  snapshotsSteps,
  type DomSnapshotSettings,
} from "../config/dom-snapshot.js";
import logger from "../logger/index.js";
import type Locator from "../locator/locator.js";
import type { PlannedStep, StepPlan } from "../steps/plan.js";
import type {
  TestDomSnapshot,
  TestFallbackEntry,
  TestSkippedStepEntry,
  TestStepEntry,
  TestStepResult,
} from "../types/test.js";
import { StepSnapshots } from "./step-snapshots.js";
import { StepTracker } from "./step-tracker.js";

/** What the report says about the steps of a test that ended */
export interface StepsReport {
  stepResults?: TestStepResult[];
  /** The snapshots taken after the steps */
  domSnapshots?: TestDomSnapshot[];
}

/** What ended a test, as far as its steps are concerned */
export interface StepsOutcome {
  /** The body failed or ran out of time: the step it was at failed */
  bodyFailed: boolean;
  stack?: string | undefined;
  skippedSteps?: readonly TestSkippedStepEntry[] | undefined;
  fallbacks?: readonly TestFallbackEntry[] | undefined;
  groups?: readonly TestStepEntry[] | undefined;
}

/**
 * The steps of one test while it runs: which step it is at (for the run's events), how each went, and the DOM
 * snapshots after each step when the run takes them. Nothing here fails a test.
 */
export class TestSteps {
  private snapshots: StepSnapshots | undefined;
  private kept: TestDomSnapshot[] = [];
  private settled = false;

  private constructor(
    private readonly plan: StepPlan,
    private readonly tracker: StepTracker,
    private readonly settings: DomSnapshotSettings,
  ) {}

  /**
   * The steps of `test` as its spec has them, or undefined when the step codec cannot read the test. `onStep` hears
   * of each step the test gets to, with how many it has.
   */
  public static async open(
    test: { file: string; name: string },
    settings: DomSnapshotSettings,
    onStep?: (step: number, total: number) => void,
    page?: () => Page | undefined,
  ): Promise<TestSteps | undefined> {
    try {
      const source = await readFile(test.file, "utf8");
      // Loaded only here: reading specs needs the TypeScript parser
      const { planSteps } = await import("../steps/plan.js");
      const plan = planSteps(source, test.name);
      if (!plan || plan.steps.length === 0) return undefined;
      let steps: TestSteps | undefined;
      const tracker = new StepTracker(plan, test.file, {
        onEnter: (step) => onStep?.(step.number, plan.steps.length),
        ...(snapshotsSteps(settings.mode) && {
          afterUse: (step: PlannedStep) =>
            steps?.snapshots?.after(page?.(), step.number) ?? Promise.resolve(),
        }),
      });
      steps = new TestSteps(plan, tracker, settings);
      return steps;
    } catch (err) {
      logger.debug("Could not read the steps of the test", { err });
      return undefined;
    }
  }

  /** Starts following the test; its snapshots go to `testFolder` of `resultDir`. The returned function stops */
  public watch(resultDir: string, testFolder: string): () => void {
    if (snapshotsSteps(this.settings.mode))
      this.snapshots = new StepSnapshots(this.settings, resultDir, testFolder);
    return this.tracker.watch();
  }

  /**
   * The element the step a failure with this stack is at acted on or waited for, as a locator of the page: when
   * the step codec reads the step and it has one
   */
  public async target(
    page: Page | undefined,
    stack: string | undefined,
  ): Promise<Locator | undefined> {
    const number = this.failingStep(stack);
    const planned =
      number === undefined ? undefined : this.plan.steps[number - 1];
    if (!page || !planned || !("locator" in planned.step)) return undefined;
    const { locatorFromSpec } = await import("../steps/build.js");
    return locatorFromSpec(page, planned.step.locator);
  }

  /** The step a failure with this stack is at */
  public failingStep(stack: string | undefined): number | undefined {
    const index = this.tracker.failingStep(stack);
    return index === undefined ? undefined : index + 1;
  }

  /**
   * The test ended: the snapshots it keeps, written now when the run holds them until a failure (`retain-on-failure`).
   * The step it failed at has the failure's own snapshot instead of one after it
   */
  public async settle(failed: boolean, failedAt?: number): Promise<void> {
    if (this.settled || !this.snapshots) return;
    this.settled = true;
    this.tracker.end();
    this.kept = await this.snapshots.finish(failed, failedAt);
  }

  /** What the report lists about the steps */
  public report(outcome: StepsOutcome): Required<StepsReport> {
    const byTop = <T>(entries: readonly ({ step: number } & T)[] | undefined) =>
      new Map(entries?.map(({ step, ...rest }) => [step - 1, rest]));
    const skipped = byTop(outcome.skippedSteps);
    const healed = byTop(outcome.fallbacks);
    const stepResults = this.tracker.results({
      failed: outcome.bodyFailed,
      ...(outcome.stack && { stack: outcome.stack }),
      skipped: new Map(
        [...skipped].map(([top, { browsers }]) => [top, browsers]),
      ),
      healed: new Map(
        [...healed].map(([top, { from, to }]) => [top, { from, to }]),
      ),
      ...(outcome.groups && { groups: outcome.groups }),
    });
    return { stepResults, domSnapshots: this.kept };
  }
}

/** What a test's result lists about its steps and DOM snapshots: the steps', then the failure's at its step */
export function reportSteps(
  steps: TestSteps | undefined,
  failure: TestDomSnapshot | undefined,
  outcome: StepsOutcome,
): StepsReport {
  const report = steps?.report(outcome);
  const step = outcome.bodyFailed
    ? steps?.failingStep(outcome.stack)
    : undefined;
  const domSnapshots = [
    ...(report?.domSnapshots ?? []),
    ...(failure ? [{ ...failure, ...(step && { step }) }] : []),
  ];
  return {
    ...(report && { stepResults: report.stepResults }),
    ...(domSnapshots.length > 0 && { domSnapshots }),
  };
}
