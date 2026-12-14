import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { planSteps } from "../steps/plan.js";
import { stepAt, StepTracker } from "./step-tracker.js";

const FILE = "/project/specs/a.spec.ts";

const SPEC = `import { expect, test } from "@revektory/samurai-framework";

test("t", async ({ page }) => {
  await page.goto("/");
  await test.step("Pay", async () => {
    await page.getByText("Pay").click();
    await page.getByText("Sure").click();
  });
  if (browserName === "chrome") {
    await page.getByText("Chrome only").click();
  }
  await page.getByText("Done").click();
  await page.getByText("Close").click();
});
`;

const plan = planSteps(SPEC, "t")!;

/** A stack as V8 writes it, innermost first */
const stack = (...lines: number[]) =>
  ["Error", ...lines.map((line) => `    at x (file://${FILE}:${line}:5)`)].join(
    "\n",
  );

/** Walks the tracker through the lines, as the page's methods would report them */
function walk(tracker: StepTracker, ...stacks: string[]) {
  for (const s of stacks)
    (tracker as unknown as { onStack(s: string): void }).onStack(s);
}

describe("stepAt", () => {
  it("finds the step of the outermost line in the body, inside a group the line within it", () => {
    assert.equal(stepAt(plan, [4]), 0);
    // A helper's line outside the body, then the body's line
    assert.equal(stepAt(plan, [20, 4]), 0);
    // Inside the group, with the group's own line outside it
    assert.equal(stepAt(plan, [7, 5]), 2);
    // Only the line inside the group, as after an await
    assert.equal(stepAt(plan, [6]), 1);
    assert.equal(stepAt(plan, [1]), undefined);
  });
});

describe("StepTracker.results", () => {
  it("passes the steps the test went through, and a step without a time when it never used the page", () => {
    const tracker = new StepTracker(plan, FILE);
    walk(tracker, stack(4), stack(6, 5), stack(7, 5), stack(13));
    const results = tracker.results({
      failed: false,
      skipped: new Map([[2, ["chrome"]]]),
      healed: new Map([[3, { from: "a", to: "b" }]]),
      groups: [{ title: "Pay", status: "passed", duration: 40 }],
    });
    assert.deepEqual(
      results.map((r) =>
        "group" in r
          ? {
              group: r.group,
              status: r.status,
              duration: r.duration,
              steps: r.steps.map((s) => ("step" in s ? s.status : "")),
            }
          : {
              step: r.step,
              status: r.status,
              timed: r.duration !== undefined,
              browsers: r.browsers,
              healed: r.healed,
            },
      ),
      [
        {
          step: 1,
          status: "passed",
          timed: true,
          browsers: undefined,
          healed: undefined,
        },
        {
          group: "Pay",
          status: "passed",
          duration: 40,
          steps: ["passed", "passed"],
        },
        {
          step: 4,
          status: "skipped",
          timed: false,
          browsers: ["chrome"],
          healed: undefined,
        },
        {
          step: 5,
          status: "healed",
          timed: false,
          browsers: undefined,
          healed: { from: "a", to: "b" },
        },
        {
          step: 6,
          status: "passed",
          timed: true,
          browsers: undefined,
          healed: undefined,
        },
      ],
    );
  });

  it("fails the step the failure's stack names, and the steps after it did not run", () => {
    const tracker = new StepTracker(plan, FILE);
    walk(tracker, stack(4), stack(6, 5));
    const results = tracker.results({ failed: true, stack: stack(6, 5) });
    const group = results[1] as { status: string; steps: { status: string }[] };
    assert.equal(group.status, "failed");
    assert.deepEqual(
      group.steps.map((s) => s.status),
      ["failed", "not-run"],
    );
    assert.deepEqual(
      results.slice(2).map((r) => r.status),
      ["not-run", "not-run", "not-run"],
    );
  });

  it("fails the step the test was at when the failure names no line", () => {
    const tracker = new StepTracker(plan, FILE);
    walk(tracker, stack(4), stack(12));
    assert.equal(tracker.failingStep(undefined), 4);
    assert.equal(tracker.last?.number, 5);
  });
});
