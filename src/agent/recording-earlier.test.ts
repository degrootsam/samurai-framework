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
    assert.equal(steps.removeLater(4, "w"), undefined);
    assert.deepEqual(order(now()), ["1", "new", "2", "Four", "5"]);
    assert.equal(steps.removeLater(5, "w"), undefined);
    assert.deepEqual(order(now()), ["1", "new", "2", "Four"]);
    assert.equal(steps.changes.length, 2);
    steps.putBackChanges();
    assert.deepEqual(order(now()), ["1", "new", "2", "Three", "Four", "5"]);
    assert.equal(steps.count, 2);
  });
});

test("a check may be taken out, a step before the agent's never", async () => {
  await continuing(1, (steps, now) => {
    assert.match(steps.removeLater(1, "w")!, /not one of yours after/);
    assert.equal(steps.removeLater(4, "w"), undefined);
    assert.doesNotMatch(now(), /Four/);
  });
});

test("restore brings back the steps taken out after its checkpoint", async () => {
  await continuing(1, (steps, now) => {
    const at = steps.checkpoint();
    steps.observe({ type: "goto", url: "http://x.test/new" });
    steps.removeLater(4, "w");
    steps.restore(at);
    assert.equal(now(), at.source);
    assert.equal(steps.count, 1);
    assert.equal(steps.changes.length, 0);
    assert.equal(steps.after.length, 4);
  });
});

test("goBack is refused once a step of the person's was taken out", async () => {
  await continuing(3, (steps) => {
    assert.equal(steps.removeLater(5, "w"), undefined);
    assert.match(steps.goBack(1)!, /before you change or take out/);
  });
});

test("the agent's last step replaces the person's next one, its next steps go after it, and undo stops there", async () => {
  await continuing(2, (steps, now) => {
    assert.match(
      (steps.changeable(3) as { problem: string }).problem,
      /write the step/,
    );
    steps.observe({ type: "goto", url: "http://x.test/new" });
    assert.match(
      (steps.changeable(5) as { problem: string }).problem,
      /right after your last step; that is step 4/,
    );
    const found = steps.changeable(4);
    assert.ok("after" in found);
    assert.equal(found.before.kind, "click");
    steps.holdLast();
    assert.deepEqual(order(now()), ["1", "2", "Three", "Four", "5"]);
    steps.replaceNext(found.after, "w");
    assert.deepEqual(order(now()), ["1", "2", "new", "Four", "5"]);
    assert.equal(steps.count, 3);
    assert.deepEqual(
      steps.changes.map(({ kind, index }) => [kind, index]),
      [["changed", 2]],
    );
    steps.observe({ type: "goto", url: "http://x.test/later" });
    assert.deepEqual(order(now()), ["1", "2", "new", "later", "Four", "5"]);
    assert.equal(steps.undo(5), 1);
    assert.deepEqual(order(now()), ["1", "2", "new", "Four", "5"]);
  });
});

test("a change and a removal go back as they were, and the agent's new steps stay", async () => {
  await continuing(2, (steps, now) => {
    steps.observe({ type: "goto", url: "http://x.test/new" });
    const found = steps.changeable(4);
    assert.ok("after" in found);
    steps.holdLast();
    steps.replaceNext(found.after, "w");
    steps.observe({ type: "goto", url: "http://x.test/later" });
    assert.equal(steps.removeLater(6, "w"), undefined);
    assert.deepEqual(order(now()), ["1", "2", "new", "later", "Four"]);
    assert.deepEqual(
      steps.changes.map(({ kind, index }) => [kind, index]),
      [
        ["changed", 2],
        ["removed", 5],
      ],
    );
    steps.putBackChanges();
    assert.deepEqual(order(now()), ["1", "2", "Three", "later", "Four", "5"]);
    assert.equal(steps.changes.length, 0);
  });
});

test("a step the person kept stays, and the agent's held step is gone", async () => {
  await continuing(2, (steps, now) => {
    steps.observe({ type: "goto", url: "http://x.test/new" });
    steps.holdLast();
    steps.dropHeld();
    assert.deepEqual(order(now()), ["1", "2", "Three", "Four", "5"]);
    assert.equal(steps.count, 2);
  });
});
