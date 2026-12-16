import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { testBrowser } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

const SPEC = `import { test, expect } from ${API};
test("the shop is mocked", async ({ page }) => {
  await page.goto("http://shop.example.test/");
  await expect(page.getByRole("heading")).toHaveText("Shop is down");
});
`;

/** A project without code fixtures, with one network fixture file that the config attaches to every test */
function project(fixture: object, spec = SPEC) {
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
  writeFileSync(path.join(dir, "specs/shop.spec.ts"), spec);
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

test(
  "a network fixture file replays a HAR file to the page of a test: the file's answers, nothing else",
  { timeout: 180000 },
  async () => {
    const dir = project(
      { options: { har: "har/shop.har" } },
      `import { test, expect } from ${API};
test("the shop comes from the file", async ({ page }) => {
  await page.goto("http://shop.example.test/");
  await expect(page.getByRole("heading")).toHaveText("Shop from the file");
  await expect(page.locator("#cart")).toHaveText("2 items");
  await expect(page.locator("#live")).toHaveText("blocked");
});
`,
    );
    const entry = (url: string, mimeType: string, text: string) => ({
      request: { method: "GET", url, headers: [] },
      response: {
        status: 200,
        headers: [
          { name: "Content-Type", value: mimeType },
          { name: "Content-Length", value: "1" },
        ],
        content: {
          mimeType,
          text: Buffer.from(text).toString("base64"),
          encoding: "base64",
        },
      },
    });
    mkdirSync(path.join(dir, "fixtures/har"));
    writeFileSync(
      path.join(dir, "fixtures/har/shop.har"),
      JSON.stringify({
        log: {
          entries: [
            entry(
              "http://shop.example.test/",
              "text/html",
              `<!doctype html><link rel="icon" href="data:,"><h1>Shop from the file</h1><p id="cart"></p><p id="live"></p>
<script>
fetch("/api/cart?b=2&a=1").then((r) => r.json()).then((cart) => { document.getElementById("cart").textContent = cart.items + " items"; });
fetch("/api/live").then(() => "sent", () => "blocked").then((what) => { document.getElementById("live").textContent = what; });
</script>`,
            ),
            entry(
              "http://shop.example.test/api/cart?a=1&b=2",
              "application/json",
              '{"items":2}',
            ),
          ],
        },
      }),
    );
    const staging = await run(dir, 9834, "staging");
    assert.deepEqual(
      staging.tests.map((t) => [t.status, "error" in t ? t.error : undefined]),
      [["success", undefined]],
    );
  },
);
