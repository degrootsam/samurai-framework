import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { skippedSteps } from "./skipped-steps.js";

const SPEC = `import { test } from "samurai";

test("a", async ({ page, browserName }) => {
  await page.goto("/");
  if (browserName === "chrome") {
    await page.goto("/chrome");
  }
  if (["firefox", "chrome"].includes(browserName)) {
    await page.goto("/both");
  }
  if (browserName === "firefox") {
    await page.goto("/firefox");
  }
});

test("b", async ({ page }) => {
  await page.goto("/");
});
`;

function file(source: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-skipped-"));
  const at = path.join(dir, "a.spec.ts");
  writeFileSync(at, source);
  return at;
}

describe("skippedSteps", () => {
  it("lists the steps limited to other browsers, numbered from 1", async () => {
    const at = file(SPEC);
    assert.deepEqual(await skippedSteps({ file: at, name: "a" }, "firefox"), [
      { step: 2, browsers: ["chrome"] },
    ]);
    assert.deepEqual(await skippedSteps({ file: at, name: "a" }, "chrome"), [
      { step: 4, browsers: ["firefox"] },
    ]);
  });

  it("is undefined for a test without such steps, a file without browserName or a missing file", async () => {
    assert.equal(
      await skippedSteps({ file: file(SPEC), name: "b" }, "chrome"),
      undefined,
    );
    assert.equal(
      await skippedSteps(
        { file: file('test("a", async () => {});\n'), name: "a" },
        "chrome",
      ),
      undefined,
    );
    assert.equal(
      await skippedSteps(
        { file: "/nonexistent/a.spec.ts", name: "a" },
        "chrome",
      ),
      undefined,
    );
  });
});
