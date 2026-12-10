import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { resetSecrets } from "../config/mask.js";
import { browserConfig, testBrowser } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = path.resolve("src/api.ts");
const SECRET = "evidence-s3cret-7";

const SPEC = `
import { expect, test } from ${JSON.stringify(API)};
const open = (page, body) => page.navigateTo("data:text/html," + body);
test("passes", async ({ page }) => { await open(page, "<h1>Fine</h1>"); });
test("fails", async ({ page }) => {
  await open(page, "<h1>Shop</h1><button>Pay now</button>");
  expect(1).toBe(2);
});
test("hangs", async ({ page }) => {
  test.setTimeout(6000);
  await open(page, "<h1>Slow</h1>");
  await new Promise(() => {});
});
test("shows a secret", async ({ page, secrets }) => {
  await open(page, "<h1>Key</h1><p>" + secrets.KEY + "</p>");
  expect(1).toBe(2);
});
`;

interface Entry {
  name: string;
  status: string;
  type?: string;
  evidence?: { page: string; screenshot?: string };
}

async function run(): Promise<{ dir: string; tests: Record<string, Entry> }> {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-project-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  mkdirSync(path.join(dir, "specs"));
  writeFileSync(path.join(dir, "specs/a.spec.ts"), SPEC);
  const { tests } = await runTests({
    projectDir: dir,
    config: { ...browserConfig(), srcDir: "./specs", timeout: 30000 },
    dataDir: path.join(dir, "data"),
    headless: true,
    port: 9256,
  });
  return {
    dir,
    tests: Object.fromEntries(
      (tests as Entry[]).map((entry) => [entry.name, entry]),
    ),
  };
}

process.env.SAMURAI_SECRET_KEY = SECRET;
after(() => {
  delete process.env.SAMURAI_SECRET_KEY;
  delete process.env.SAMURAI_FAILURE_EVIDENCE;
  resetSecrets();
});

test(
  "a failed test keeps its page as text and as a picture, when the run is asked to",
  { timeout: 120000 },
  async () => {
    process.env.SAMURAI_FAILURE_EVIDENCE = "1";
    const { dir, tests } = await run();
    const read = (relative: string) =>
      readFileSync(path.join(dir, "result", relative), "utf8");
    assert.equal(tests["passes"]!.evidence, undefined);

    const failed = tests["fails"]!.evidence!;
    const folder = `failures/${testBrowser()}/a.spec/fails`;
    assert.deepEqual(failed, {
      page: `${folder}/page.txt`,
      screenshot: `${folder}/page.png`,
    });
    assert.match(
      read(failed.page),
      /heading "Shop" level=1\n.*button "Pay now"/,
    );
    assert.ok(existsSync(path.join(dir, "result", failed.screenshot!)));

    const hung = tests["hangs"]!;
    assert.equal(hung.type, "timeout");
    assert.match(read(hung.evidence!.page), /heading "Slow"/);

    const secret = tests["shows a secret"]!.evidence!;
    assert.equal(secret.screenshot, undefined);
    assert.ok(!read(secret.page).includes(SECRET));
  },
);

test("a run that is not asked to keeps none", { timeout: 120000 }, async () => {
  delete process.env.SAMURAI_FAILURE_EVIDENCE;
  const { dir, tests } = await run();
  assert.equal(tests["fails"]!.status, "failed");
  assert.equal(tests["fails"]!.evidence, undefined);
  assert.ok(!existsSync(path.join(dir, "result/failures")));
});
