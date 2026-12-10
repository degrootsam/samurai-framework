import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSpec } from "../../steps/parse.js";
import { missingChecks } from "./checks.js";

const steps = (...lines: string[]) =>
  parseSpec(
    `import { expect, test } from "x";\ntest("t", async ({ page }) => {\n${lines.join("\n")}\n});`,
  )[0]!.steps.map(({ step }) => step);

const CLICK = `await page.getByRole("button", { name: "Pay" }).click();`;
const PAID = `await expect(page.getByTestId("note")).toHaveText("Paid");`;

test("a check found another way, and steps that check nothing, may change", () => {
  const now = steps(
    `await page.getByTestId("pay").click();`,
    `await expect(page.getByRole("status")).toHaveText("Paid");`,
  );
  assert.deepEqual(missingChecks(steps(CLICK, PAID), now), []);
});

test("a check that is gone, says something else or is turned around is missing", () => {
  const before = steps(CLICK, PAID);
  for (const now of [
    steps(CLICK),
    steps(CLICK, PAID.replace("toHaveText", "toContainText")),
    steps(CLICK, PAID.replace('"Paid"', '"Pai"')),
    steps(CLICK, PAID.replace(").toHaveText", ").not.toHaveText")),
  ])
    assert.equal(missingChecks(before, now).length, 1);
});

test("the same check twice has to be there twice", () => {
  assert.equal(missingChecks(steps(PAID, PAID), steps(PAID)).length, 1);
});
