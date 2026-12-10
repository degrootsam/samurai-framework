import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { browserConfig } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = path.resolve("src/api.ts");

const SPEC = `import { describe, test } from ${JSON.stringify(API)};
describe("shop", () => {
  test("pays", async ({ page }) => {
    await page.setContent("<button data-testid=go>Go</button><button>Pay</button>");
    await page.getByTestId("go").withFallbacks(page.getByText("Go")).click();
    await page.getByTestId("pay").withFallbacks(page.getByText("Pay now"), page.getByRole("button", { name: "Pay" })).click();
  });
});
`;

test(
  "a result tells which steps found their element with a fallback only",
  { timeout: 90000 },
  async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "samurai-project-"));
    writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
    mkdirSync(path.join(dir, "specs"));
    writeFileSync(path.join(dir, "specs/a.spec.ts"), SPEC);
    const summary = await runTests({
      projectDir: dir,
      config: { ...browserConfig(), srcDir: "./specs", timeout: 30000 },
      dataDir: path.join(dir, "data"),
      headless: true,
      workers: 1,
      port: 9258,
    });
    assert.equal(summary.status, "success");
    const [result] = summary.tests;
    assert.deepEqual("fallbacks" in result! && result.fallbacks, [
      {
        step: 3,
        from: 'page.getByTestId("pay")',
        to: 'page.getByRole("button", { name: "Pay" })',
        single: true,
      },
    ]);
  },
);
