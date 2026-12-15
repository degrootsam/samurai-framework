import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { testBrowser } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

/** A project without code fixtures, with one network fixture file that the config attaches to every test */
function project(fixture: object) {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-fixture-files-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(
    path.join(dir, "samurai.config.ts"),
    `export default {
  srcDir: "./specs", timeout: 30000, expect: { timeout: 2000 }, forbidOnly: false,
  browsers: [${JSON.stringify(testBrowser())}],
  environments: { staging: {}, production: {} },
  use: { fixtures: { shopDown: true } },
};`,
  );
  mkdirSync(path.join(dir, "fixtures"));
  writeFileSync(
    path.join(dir, "fixtures/shopDown.fixture.json"),
    JSON.stringify({ kind: "network", name: "shopDown", ...fixture }),
  );
  writeFileSync(path.join(dir, "fixtures/down.html"), "<h1>Shop is down</h1>");
  mkdirSync(path.join(dir, "specs"));
  // the plain test: the fixture reaches it through the config's use.fixtures
  writeFileSync(
    path.join(dir, "specs/shop.spec.ts"),
    `import { test, expect } from ${API};
test("the shop is mocked", async ({ page }) => {
  await page.goto("http://shop.example.test/");
  await expect(page.getByRole("heading")).toHaveText("Shop is down");
});
`,
  );
  return dir;
}

const run = (dir: string, port: number, environment: string) =>
  runTests({
    projectDir: dir,
    dataDir: path.join(dir, "data"),
    headless: true,
    port,
    workers: 1,
    reportPath: false,
    environment,
  });

test(
  "a network fixture file mocks the page of a plain test it is attached to, with its environment's values",
  { timeout: 180000 },
  async () => {
    const dir = project({
      options: {
        rules: [
          {
            url: "http://shop.example.test/",
            action: "fulfill",
            bodyFile: "down.html",
            headers: { "content-type": "text/html" },
          },
        ],
      },
      environments: { production: { rules: [] } },
    });
    const staging = await run(dir, 9831, "staging");
    assert.deepEqual(
      staging.tests.map((t) => t.status),
      ["success"],
    );
    // production mocks nothing, so the made-up host cannot load
    const production = await run(dir, 9832, "production");
    assert.deepEqual(
      production.tests.map((t) => t.status),
      ["failed"],
    );
  },
);

test(
  "a fixture file turned off in an environment skips the tests that need it there",
  { timeout: 180000 },
  async () => {
    const dir = project({ off: ["production"] });
    const summary = await run(dir, 9833, "production");
    assert.deepEqual(
      summary.tests.map((t) => [t.status, "reason" in t && t.reason]),
      [["skipped", "Fixture shopDown is turned off in production"]],
    );
  },
);
