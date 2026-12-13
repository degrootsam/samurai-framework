import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { withProject } from "../runner/project.js";
import { StepRecorder } from "./recording.js";

const SPEC = `import { test, expect } from "@revektory/samurai-framework";

test("t", async ({ page }) => {
  await page.goto("http://x.test/1");
  await page.goto("http://x.test/2");
  await page.getByRole("button", { name: "Three" }).click();
  await expect(page.getByText("Four")).toBeVisible();
  await page.goto("http://x.test/5");
});
`;

async function continuing(
  at: number,
  work: (steps: StepRecorder, now: () => string) => void,
  spec = SPEC,
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-earlier-"));
  const file = path.join(dir, "a.spec.ts");
  writeFileSync(file, spec);
  await withProject({ projectDir: dir, config: {} }, async () => {
    work(new StepRecorder({ file: "a.spec.ts", test: "t", at }), () =>
      readFileSync(file, "utf8"),
    );
  });
}

const order = (source: string) =>
  [...source.matchAll(/x\.test\/(\w+)|"(Three|Four)"/g)].map(
    (m) => m[1] ?? m[2],
  );

test("goBack writes the agent's steps before an earlier step, and the rest stay after them", async () => {
  await continuing(4, (steps, now) => {
    assert.equal(steps.goBack(2), undefined);
    assert.equal(steps.first, 1);
    assert.equal(steps.count, 1);
    assert.equal(steps.before.length, 1);
    assert.equal(steps.after.length, 4);
    steps.observe({ type: "goto", url: "http://x.test/new" });
    assert.deepEqual(order(now()), ["1", "new", "2", "Three", "Four", "5"]);
    // undo stops at the new point
    assert.equal(steps.undo(5), 1);
  });
});

test("goBack is refused after the agent wrote, and outside the steps before it", async () => {
  await continuing(2, (steps) => {
    assert.match(steps.goBack(3)!, /1 to 2/);
    assert.match(steps.goBack(0)!, /1 to 2/);
    steps.observe({ type: "goto", url: "http://x.test/new" });
    assert.match(steps.goBack(1)!, /undo/);
  });
});

test("goBack never goes over custom code", async () => {
  await continuing(
    3,
    (steps) => assert.match(steps.goBack(2)!, /step 2 is custom code/),
    SPEC.replace('await page.goto("http://x.test/2");', "await qwe;"),
  );
});

test("a step of the person's after the agent's is taken out, and put back where it was", async () => {
  await continuing(1, (steps, now) => {
    steps.observe({ type: "goto", url: "http://x.test/new" });
    assert.equal(steps.removeLater(4), undefined);
    assert.deepEqual(order(now()), ["1", "new", "2", "Four", "5"]);
    assert.equal(steps.removeLater(5), undefined);
    assert.deepEqual(order(now()), ["1", "new", "2", "Four"]);
    assert.equal(steps.removedSteps.length, 2);
    steps.putBackRemoved();
    assert.deepEqual(order(now()), ["1", "new", "2", "Three", "Four", "5"]);
    assert.equal(steps.count, 2);
  });
});

test("a check, or a step before the agent's, is never taken out", async () => {
  await continuing(1, (steps) => {
    assert.match(steps.removeLater(4)!, /checks/);
    assert.match(steps.removeLater(1)!, /not one of yours after/);
  });
});

test("restore brings back the steps taken out after its checkpoint", async () => {
  await continuing(1, (steps, now) => {
    const at = steps.checkpoint();
    steps.observe({ type: "goto", url: "http://x.test/new" });
    steps.removeLater(4);
    steps.restore(at);
    assert.equal(now(), at.source);
    assert.equal(steps.count, 1);
    assert.equal(steps.removedSteps.length, 0);
    assert.equal(steps.after.length, 4);
  });
});
