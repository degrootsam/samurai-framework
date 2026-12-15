import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isGroup, planSteps, type PlanItem } from "./plan.js";

const SPEC = `import { test, expect } from "@revektory/samurai-framework";

test("checkout", async ({ page }) => {
  await page.goto("/checkout");
  await test.step("Pay", async () => {
    await page.getByRole("button", { name: "Pay now" }).click();
    await test.step("Confirm", async () => {
      await expect(page.getByText("Paid")).toBeVisible();
    });
  });
  const total = 1 + 1;
  await page.getByText("Done").click();
});

test("other", async ({ page }) => {
  await page.goto("/");
});
`;

const shape = (items: PlanItem[]): unknown[] =>
  items.map((item) =>
    isGroup(item)
      ? {
          group: item.title,
          from: item.from,
          to: item.to,
          items: shape(item.items),
        }
      : {
          n: item.number,
          kind: item.step.kind,
          from: item.from,
          to: item.to,
          top: item.top,
        },
  );

describe("planSteps", () => {
  it("numbers the statements of the body, and those of test.step groups as it goes", () => {
    const plan = planSteps(SPEC, "checkout");
    assert.ok(plan);
    assert.deepEqual(shape(plan.items), [
      { n: 1, kind: "goto", from: 4, to: 4, top: 0 },
      {
        group: "Pay",
        from: 5,
        to: 10,
        items: [
          { n: 2, kind: "click", from: 6, to: 6, top: undefined },
          {
            group: "Confirm",
            from: 7,
            to: 9,
            items: [{ n: 3, kind: "expect", from: 8, to: 8, top: undefined }],
          },
        ],
      },
      { n: 4, kind: "custom", from: 11, to: 11, top: 2 },
      { n: 5, kind: "click", from: 12, to: 12, top: 3 },
    ]);
    assert.deepEqual(
      plan.steps.map((step) => step.number),
      [1, 2, 3, 4, 5],
    );
    assert.equal(plan.from, 3);
    assert.equal(plan.to, 13);
  });

  it("knows only the tests the codec finds", () => {
    assert.equal(planSteps(SPEC, "missing"), undefined);
    assert.equal(planSteps(SPEC, "other")?.steps.length, 1);
  });
});
