import {
  isGroup,
  type PlanItem,
  type PlannedGroup,
  type PlannedStep,
  type StepPlan,
} from "../steps/plan.js";
import type { SupportedBrowser } from "../types/browser.js";
import type {
  TestStepAction,
  TestStepEntry,
  TestStepGroupRun,
  TestStepResult,
  TestStepRun,
} from "../types/test.js";
import { linesIn, watchStacks } from "./step-lines.js";

/** What a test's end tells the tracker */
export interface StepsEnd {
  /** The test failed in its body: the step it was at failed */
  failed: boolean;
  /** The stack of what failed it, to tell the failing step by its line */
  stack?: string;
  /** The steps of the test body that did not run in this browser, by index in the body */
  skipped?: ReadonlyMap<number, SupportedBrowser[]>;
  /** The steps of the test body whose locator needed a fallback, by index in the body */
  healed?: ReadonlyMap<number, { from: string; to: string }>;
  /** What `test.step` logged: a group's own status and time */
  groups?: readonly TestStepEntry[];
}

export interface StepTrackerHooks {
  /** The test got to a step */
  onEnter?: (step: PlannedStep) => void;
  /** The test left `step`: called before the next use of the page, which waits for it */
  afterStep?: (step: PlannedStep) => Promise<void>;
}

/** The step of `plan` a call stack is at: its outermost line in the test body, inside groups the line within the group */
export function stepAt(
  plan: StepPlan,
  lines: readonly number[],
): number | undefined {
  let items: readonly PlanItem[] = plan.items;
  for (const line of [...lines].reverse()) {
    if (line < plan.from || line > plan.to) continue;
    for (;;) {
      const item = items.find(({ from, to }) => from <= line && line <= to);
      if (!item) break;
      if (!isGroup(item)) return item.number - 1;
      items = item.items;
    }
  }
  return undefined;
}

/** How a step without a time of its own went */
type Status = TestStepRun["status"];

/** The step as the report keeps it: the code of a step the codec does not read stays out */
function actionOf({ step }: PlannedStep): TestStepAction {
  return step.kind === "custom" ? { kind: "custom" } : step;
}

/**
 * Follows a test through the steps of its spec, by the lines that use the page: when each step started and ended,
 * and which one the test was at when it failed. A step that never uses the page has no time of its own.
 */
export class StepTracker {
  private current: number | undefined;
  private readonly started = new Map<number, number>();
  private readonly ended = new Map<number, number>();
  private due: number | undefined;
  private capturing = false;

  constructor(
    private readonly plan: StepPlan,
    private readonly file: string,
    private readonly hooks: StepTrackerHooks = {},
  ) {}

  /** Starts following; the returned function stops */
  public watch(): () => void {
    return watchStacks(
      (stack) => this.onStack(stack),
      this.hooks.afterStep ? () => this.gate() : undefined,
    );
  }

  /** How many steps the test has */
  public get total(): number {
    return this.plan.steps.length;
  }

  private onStack(stack: string): void {
    if (this.capturing) return;
    const index = stepAt(this.plan, linesIn(stack, this.file));
    if (index === undefined || index === this.current) return;
    const now = Date.now();
    if (this.current !== undefined) {
      this.ended.set(this.current, now);
      this.due = this.current;
    }
    this.current = index;
    if (!this.started.has(index)) this.started.set(index, now);
    this.hooks.onEnter?.(this.plan.steps[index]!);
  }

  private gate(): Promise<void> | undefined {
    if (this.due === undefined || this.capturing || !this.hooks.afterStep)
      return undefined;
    const step = this.plan.steps[this.due]!;
    this.due = undefined;
    this.capturing = true;
    const entered = this.current;
    return this.hooks.afterStep(step).finally(() => {
      this.capturing = false;
      // The time a capture takes is not the step's: the step it waited in starts when it is done
      if (entered !== undefined && entered === this.current)
        this.started.set(entered, Date.now());
    });
  }

  /** The last step the test got to, when it reached one */
  public get last(): PlannedStep | undefined {
    return this.current === undefined
      ? undefined
      : this.plan.steps[this.current];
  }

  /** The body ended: the step it was at ends now */
  public end(): void {
    if (this.current !== undefined && !this.ended.has(this.current))
      this.ended.set(this.current, Date.now());
  }

  /** The step that failed: the one the failure's stack names, else the last one the test got to */
  public failingStep(stack: string | undefined): number | undefined {
    const named = stack
      ? stepAt(this.plan, linesIn(stack, this.file))
      : undefined;
    return named ?? this.current;
  }

  /** The test's steps as the report lists them */
  public results(end: StepsEnd): TestStepResult[] {
    this.end();
    const failing = end.failed ? this.failingStep(end.stack) : undefined;
    const lastSeen = Math.max(-1, ...this.started.keys());
    const statusOf = (index: number, top: number | undefined): Status => {
      if (top !== undefined && end.skipped?.has(top)) return "skipped";
      if (index === failing) return "failed";
      if (end.failed && index > (failing ?? lastSeen)) return "not-run";
      return top !== undefined && end.healed?.has(top) ? "healed" : "passed";
    };
    const stepResult = (step: PlannedStep): TestStepRun => {
      const index = step.number - 1;
      const status = statusOf(index, step.top);
      const start = this.started.get(index);
      const stop = this.ended.get(index);
      const browsers =
        step.top === undefined ? undefined : end.skipped?.get(step.top);
      const healed =
        step.top === undefined ? undefined : end.healed?.get(step.top);
      return {
        step: step.number,
        action: actionOf(step),
        status,
        ...(start !== undefined &&
          stop !== undefined &&
          status !== "skipped" && {
            startedAt: start,
            duration: Math.max(0, stop - start),
          }),
        ...(status === "skipped" && browsers && { browsers }),
        ...(status === "healed" && healed && { healed }),
      };
    };
    const logged = flatten(end.groups ?? []);
    let next = 0;
    const groupResult = (group: PlannedGroup): TestStepResult => {
      const steps = group.items.map(item);
      const entry = logged[next];
      const log = entry?.title === group.title ? logged[next++] : undefined;
      return { group: group.title, ...groupStatus(steps, log), steps };
    };
    const item = (planned: PlanItem): TestStepResult =>
      isGroup(planned) ? groupResult(planned) : stepResult(planned);
    return this.plan.items.map(item);
  }
}

/** `test.step` entries in the order they started, nested ones after their parent */
function flatten(entries: readonly TestStepEntry[]): TestStepEntry[] {
  return entries.flatMap((entry) => [entry, ...flatten(entry.steps ?? [])]);
}

/** A group's status and time: what `test.step` logged, else what its steps say */
function groupStatus(
  steps: readonly TestStepResult[],
  log: TestStepEntry | undefined,
): { status: TestStepGroupRun["status"]; duration?: number } {
  if (log)
    return {
      status: log.status === "skipped" ? "not-run" : log.status,
      duration: log.duration,
    };
  const statuses = steps.map((step) => step.status);
  const status: TestStepGroupRun["status"] = statuses.includes("failed")
    ? "failed"
    : statuses.every((s) => s === "not-run")
      ? "not-run"
      : "passed";
  return { status };
}
