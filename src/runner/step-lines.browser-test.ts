import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { browserConfig } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = path.resolve("src/api.ts");

const SPEC = `import { expect, test } from ${JSON.stringify(API)};
test("walks", async ({ page }) => {
  await page.setContent("<button>Pay</button><p>Ready</p>");
  await page.getByRole("button", { name: "Pay" }).click();
  const answer = 41 + 1;
  expect(answer).toBe(42);
  await expect(page.getByText("Ready")).toBeVisible();
});
`;

after(() => {
  delete process.env.SAMURAI_STEP_LINES;
});

test(
  "a run tells the lines of the spec its test gets to, when it is asked to",
  { timeout: 90000 },
  async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "samurai-project-"));
    writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
    mkdirSync(path.join(dir, "specs"));
    writeFileSync(path.join(dir, "specs/a.spec.ts"), SPEC);
    const run = async () => {
      const lines: number[] = [];
      const summary = await runTests({
        projectDir: dir,
        config: { ...browserConfig(), srcDir: "./specs", timeout: 30000 },
        dataDir: path.join(dir, "data"),
        headless: true,
        workers: 1,
        port: 9257,
        onEvent: (event) => {
          if (event.type === "test-line") lines.push(event.line);
        },
      });
      assert.equal(summary.status, "success");
      return lines;
    };
    assert.deepEqual(await run(), []);
    process.env.SAMURAI_STEP_LINES = "1";
    assert.deepEqual(await run(), [3, 4, 7]);
  },
);
