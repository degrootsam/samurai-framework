import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { withProject } from "../../runner/project.js";
import type { Step } from "../../steps/model.js";
import { StepRecorder } from "../recording.js";
import { ReplayError } from "../replay.js";
import type { AgentEvent } from "../types.js";
import {
  afterFix,
  allowReplayFix,
  cannotFix,
  fixingReplay,
  keptStep,
  replayFixSection,
  replayLeft,
  ReplayFixError,
  startReplayFix,
} from "./replay-fix.js";

const SPEC = `import { test, expect } from "@revektory/samurai-framework";

test("t", async ({ page }) => {
  await page.goto("http://x.test/1");
  await page.getByRole("button", { name: "Two" }).click();
  await page.goto("http://x.test/3");
  await page.getByRole("button", { name: "Four" }).click();
  await page.goto("http://x.test/5");
});
`;

async function continuing(
  at: number,
  work: (steps: StepRecorder, now: () => string) => Promise<void>,
  allow = true,
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-replay-fix-"));
  const file = path.join(dir, "a.spec.ts");
  writeFileSync(file, SPEC);
  await withProject({ projectDir: dir, config: {} }, async () => {
    const steps = new StepRecorder({ file: "a.spec.ts", test: "t", at });
    if (allow) allowReplayFix(steps);
    await work(steps, () => readFileSync(file, "utf8"));
  });
}

const failed = (n: number) =>
  new ReplayError(`step ${n} (…) failed: not found`, n, "not found");

/** What the agent's replaceStep does: its last step takes the place of the person's next one */
function replaceNext(steps: StepRecorder, name: string): Step {
  steps.observe({ type: "goto", url: `http://x.test/${name}` });
  const found = steps.changeable(steps.count + 1);
  assert.ok(!("problem" in found));
  steps.holdLast();
  steps.replaceNext(found.after, "renamed");
  return found.before;
}

test("a step that fails while replaying moves the agent before it, and tells the person", async () => {
  await continuing(4, async (steps) => {
    const events: AgentEvent[] = [];
    assert.equal(
      startReplayFix(steps, failed(2), 4, (e) => events.push(e)),
      true,
    );
    assert.equal(steps.count, 1);
    assert.equal(steps.after.length, 4);
    assert.deepEqual(events, [
      { type: "continue-at", at: 1 },
      { type: "replay-fix", step: 2, error: "not found", continueAt: 4 },
    ]);
    assert.equal(fixingReplay(steps), true);
    assert.match(replayFixSection(steps), /step 2 of the test failed/);
    assert.match(replayFixSection(steps), /replayed up to step 4/);
  });
});

test("without the option, or without a step number, the replay error ends the run as before", async () => {
  await continuing(
    4,
    async (steps) => {
      assert.equal(
        startReplayFix(steps, failed(2), 4, () => {}),
        false,
      );
    },
    false,
  );
  await continuing(4, async (steps) => {
    assert.equal(
      startReplayFix(steps, new ReplayError("no page"), 4, () => {}),
      false,
    );
    assert.equal(
      startReplayFix(steps, new Error("x"), 4, () => {}),
      false,
    );
    assert.equal(fixingReplay(steps), false);
    assert.equal(replayFixSection(steps), "");
  });
});

test("once the step is fixed, the replay goes on to where the agent continues", async () => {
  await continuing(4, async (steps, now) => {
    const events: AgentEvent[] = [];
    const emit = (e: AgentEvent) => events.push(e);
    startReplayFix(steps, failed(2), 4, emit);
    const person = replaceNext(steps, "Deux");
    const played: number[] = [];
    const told = await afterFix(
      steps,
      person,
      async (list, onStep) => {
        played.push(list.length);
        onStep?.(1, list.length, "goto");
      },
      emit,
    );
    assert.deepEqual(played, [4]);
    assert.match(told, /replayed up to step 4/);
    assert.equal(steps.count, 4);
    assert.equal(steps.after.length, 1);
    assert.equal(fixingReplay(steps), false);
    assert.deepEqual(events.slice(2), [
      { type: "replay", n: 1, total: 4, text: "goto" },
      { type: "continue-at", at: 4 },
    ]);
    assert.match(now(), /x\.test\/Deux/);
    assert.equal(replayLeft(steps), undefined);
  });
});

test("another step that fails in that replay is fixed the same way", async () => {
  await continuing(4, async (steps) => {
    startReplayFix(steps, failed(2), 4, () => {});
    const person = replaceNext(steps, "Deux");
    const told = await afterFix(
      steps,
      person,
      async () => {
        throw failed(4);
      },
      () => {},
    );
    assert.match(told, /Then step 4 of the test failed/);
    assert.equal(steps.count, 3);
    assert.equal(fixingReplay(steps), true);
  });
});

test("a step the agent may not change ends the run saying it could not fix it", async () => {
  const spec = `import { test } from "@revektory/samurai-framework";

test("t", async ({ page }) => {
  await page.goto("http://x.test/1");
  await page.screenshot({ path: "a.png" });
});
`;
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-replay-fix-"));
  writeFileSync(path.join(dir, "a.spec.ts"), spec);
  await withProject({ projectDir: dir, config: {} }, async () => {
    const steps = new StepRecorder({ file: "a.spec.ts", test: "t", at: 2 });
    allowReplayFix(steps);
    assert.equal(
      startReplayFix(steps, failed(2), 2, () => {}),
      false,
    );
    const ended = cannotFix(steps, failed(2));
    assert.ok(ended instanceof ReplayFixError);
    assert.equal(ended.tried, "failed");
    assert.equal(ended.step, 2);
  });
});

test("without the option a replay error is not changed", async () => {
  await continuing(
    4,
    async (steps) => {
      const error = failed(2);
      assert.equal(cannotFix(steps, error), error);
    },
    false,
  );
});

test("a change to another step does not count as the fix", async () => {
  await continuing(4, async (steps) => {
    startReplayFix(steps, failed(2), 4, () => {});
    assert.equal(
      await afterFix(
        steps,
        steps.after[2]!,
        async () => {},
        () => {},
      ),
      "",
    );
    assert.equal(fixingReplay(steps), true);
  });
});

test("the run ends with the step's error: kept by the person, or not fixed", async () => {
  await continuing(4, async (steps) => {
    startReplayFix(steps, failed(2), 4, () => {});
    assert.equal(replayLeft(steps)?.tried, "failed");
    assert.equal(replayLeft(steps)?.step, 2);
    assert.equal(keptStep(steps, steps.after[1]!), false);
    assert.equal(keptStep(steps, steps.after[0]!), true);
    assert.equal(replayLeft(steps)?.tried, "kept");
    assert.match(replayLeft(steps)!.message, /step 2/);
  });
});

test("putting the test back after the replay went on past a removed step", async () => {
  await continuing(4, async (steps, now) => {
    const before = now();
    startReplayFix(steps, failed(2), 4, () => {});
    assert.equal(steps.removeLater(2, "gone"), undefined);
    await afterFix(
      steps,
      steps.changes[0]!.before,
      async () => {},
      () => {},
    );
    assert.equal(steps.count, 3);
    steps.putBackChanges();
    assert.equal(now(), before);
    assert.equal(steps.count, 4);
  });
});
