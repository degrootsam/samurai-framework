import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { applyEdit } from "../steps/edit.js";
import type { LocatorSpec, Step } from "../steps/model.js";
import { parseSpec } from "../steps/parse.js";
import { browserConfig, testBrowser } from "../testing/test-browser.js";
import type { SupportedBrowser } from "../types/browser.js";
import { runTests } from "./run.js";

const API = path.resolve("src/api.ts");

const BASE = `import { expect, test } from ${JSON.stringify(API)};
test("per browser", async ({ page }) => {
  await page.setContent("<input data-testid=a><input data-testid=b>");
});
`;

const field = (testId: string): LocatorSpec => ({
  chain: [{ method: "getByTestId", testId }],
  fallbacks: [],
});
const fill = (testId: string, browser: SupportedBrowser): Step => ({
  kind: "fill",
  locator: field(testId),
  value: { kind: "literal", value: browser },
  browsers: [browser],
});
const check = (
  testId: string,
  browsers: SupportedBrowser[],
  value?: string,
): Step => ({
  kind: "expect",
  locator: field(testId),
  not: false,
  expectation:
    value === undefined
      ? { matcher: "toBeEmpty" }
      : { matcher: "toHaveValue", expected: value },
  browsers,
});

/** Steps 2 to 8: each field is filled in one browser only, and the checks after them hold only if that is so */
const STEPS: Step[] = [
  fill("a", "chrome"),
  fill("b", "firefox"),
  check("a", ["chrome"], "chrome"),
  check("a", ["firefox"]),
  check("b", ["firefox"], "firefox"),
  check("b", ["chrome"]),
  {
    kind: "expect",
    locator: field("a"),
    not: false,
    expectation: { matcher: "toBeVisible" },
    browsers: ["firefox", "chrome"],
  },
];

test(
  "a step limited to some browsers runs only in them, and the result lists the ones it skipped",
  { timeout: 90000 },
  async () => {
    const source = STEPS.reduce(
      (text, step, i) =>
        applyEdit(text, { op: "insert", test: 0, index: i + 1, step }),
      BASE,
    );
    assert.match(source, /async \(\{ page, browserName \}\)/);
    assert.deepEqual(
      parseSpec(source)[0]!
        .steps.slice(1)
        .map(({ step }) => step),
      STEPS,
    );
    const dir = mkdtempSync(path.join(tmpdir(), "samurai-project-"));
    writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
    mkdirSync(path.join(dir, "specs"));
    writeFileSync(path.join(dir, "specs/a.spec.ts"), source);
    const summary = await runTests({
      projectDir: dir,
      config: { ...browserConfig(), srcDir: "./specs", timeout: 30000 },
      dataDir: path.join(dir, "data"),
      headless: true,
      workers: 1,
      port: 9821,
    });
    const [result] = summary.tests;
    assert.equal(summary.status, "success", JSON.stringify(result));
    const other = testBrowser() === "chrome" ? "firefox" : "chrome";
    assert.deepEqual(
      "skippedSteps" in result! && result.skippedSteps,
      STEPS.flatMap((step, i) =>
        step.kind !== "custom" && step.browsers?.join() === other
          ? [{ step: i + 2, browsers: [other] }]
          : [],
      ),
    );
  },
);
