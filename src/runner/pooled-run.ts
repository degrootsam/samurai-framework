import type { SupportedBrowser } from "../types/browser.js";
import type { SamuraiGroup } from "../types/config.js";
import type { RegisteredTestCase, TestResult } from "../types/test.js";
import type { ResolvedGroup } from "./groups.js";
import type TestReporter from "./reporter.js";
import { idOf } from "./select.js";
import type { RunUnit } from "./serial.js";
import { staticSkip } from "./skip.js";
import type { RunHooks } from "./worker-pool.js";
import type { WorkItem } from "./worker-protocol.js";

/** What a run needs from a worker pool: `WorkerPool` itself, or a fake in tests */
export interface PooledRunner {
  run(items: WorkItem[], hooks?: RunHooks): Promise<TestResult[]>;
}

/** A test in a browser, as the run lists it: the work item at the same position says the same in a form a worker reads */
export interface PlannedTest {
  test: RegisteredTestCase;
  browser: SupportedBrowser;
}

/**
 * Lists the run: every selected test in the first browser, then every selected test in the next one. The
 * position in the list is the item's `index`. `serialKey` says which group makes a test run alone, `unitOf` which
 * tests must run one after the other on one worker (a serial block, a file). `inputs`, the run's input values, go
 * with every item. `runsIn` says which browsers a test runs in (all of them unless a group names its own).
 */
export function planItems(
  selected: RegisteredTestCase[],
  browsers: SupportedBrowser[],
  serialKey: (test: RegisteredTestCase) => string | undefined,
  inputs?: Record<string, string>,
  unitOf: (test: RegisteredTestCase) => RunUnit | undefined = () => undefined,
  runsIn: (
    test: RegisteredTestCase,
    browser: SupportedBrowser,
  ) => boolean = () => true,
): { items: WorkItem[]; planned: PlannedTest[] } {
  const planned = browsers.flatMap((browser) =>
    selected
      .filter((test) => runsIn(test, browser))
      .map((test) => ({ test, browser })),
  );
  // A test that does not run (skip, fixme) is in the plan but not in the queue; `index` is its place in the plan
  const items = planned.flatMap(({ test, browser }, index): WorkItem[] => {
    if (staticSkip(test)) return [];
    const key = serialKey(test);
    const unit = unitOf(test);
    return [
      {
        index,
        file: test.file,
        testName: test.name,
        browser,
        ...(test.group !== undefined && { group: test.group }),
        ...(key !== undefined && { serialKey: key }),
        // One unit per browser: the same block in two browsers is two runs
        ...(unit && { unit: `${unit.key}@${browser}` }),
        ...(unit?.serial && { serial: true }),
        ...(inputs !== undefined && { inputs }),
      },
    ];
  });
  return { items, planned };
}

/**
 * Which key makes a test run alone: the first of the config's groups with `workers: 1` that holds it. `groups`
 * and `configGroups` are the same list, resolved and as written.
 */
export function serialKeyOf(
  groups: ResolvedGroup[],
  configGroups: SamuraiGroup[] | undefined,
  srcDir: string,
): (test: RegisteredTestCase) => string | undefined {
  const keys = new Map<string, string>();
  groups.forEach((group, index) => {
    if (configGroups?.[index]?.workers !== 1) return;
    for (const id of group.testIds)
      if (!keys.has(id)) keys.set(id, `group:${group.name}`);
  });
  return (test) => keys.get(idOf(test, srcDir));
}

/**
 * How many items can run at the same time: each item alone counts one, and the items of one unit, or of one serial
 * key, together count one. More workers than this would only sit idle.
 */
export function concurrency(items: WorkItem[]): number {
  const keys = new Set<string>();
  let free = 0;
  for (const item of items) {
    if (item.unit !== undefined) keys.add(`unit:${item.unit}`);
    else if (item.serialKey !== undefined) keys.add(`key:${item.serialKey}`);
    else free++;
  }
  return free + keys.size;
}

/**
 * How a run goes: through the pool, in this process, or in this process because the workers could not read the
 * config (it was given as an object; a worker reads `samurai.config.ts` from the project folder)
 */
export function poolMode(input: {
  workers: number;
  items: number;
  inlineConfig: boolean;
}): "pool" | "in-process" | "inline-config" {
  if (input.workers <= 1 || input.items <= 1) return "in-process";
  return input.inlineConfig ? "inline-config" : "pool";
}

/**
 * Runs the planned items on the pool and reports them as they happen. Tests that do not run (skip, fixme) are
 * reported first, here, and never reach a worker. An item the pool answers without events
 * (a queued one cut short by an abort, or one whose worker died before it began) is reported here at the end.
 */
export async function runPooled(
  pool: PooledRunner,
  planned: PlannedTest[],
  items: WorkItem[],
  reporter: TestReporter,
  signal?: AbortSignal,
): Promise<void> {
  reporter.setOrder(planned);
  for (const { test, browser } of planned) {
    const skip = staticSkip(test);
    if (skip) reporter.onTestSkipped(test, browser, skip);
  }
  const started = new Set<number>();
  const ended = new Set<number>();
  const begin = (index: number, retry?: number) => {
    // A test run again starts again; the first start is reported once however it arrives
    if (started.has(index) && !retry) return;
    started.add(index);
    const { test, browser } = planned[index]!;
    reporter.onTestStart(test, browser, retry);
  };
  const end = (index: number, result: TestResult) => {
    begin(index);
    ended.add(index);
    const { test, browser } = planned[index]!;
    reporter.onRemoteEnd(test, browser, result);
  };

  const results = await pool.run(items, {
    ...(signal && { signal }),
    onEvent: (event) => {
      if (event.type === "test-start") begin(event.item.index, event.retry);
      else if (event.type === "test-end") end(event.item.index, event.result);
      else {
        const { test, browser } = planned[event.item.index]!;
        reporter.onTestStep(test, browser, event.step, event.total);
      }
    },
  });
  results.forEach((result, position) => {
    const index = items[position]!.index;
    if (!ended.has(index)) end(index, result);
  });
}
