import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { filesToMigrate, migrateProject } from "./migrate.js";
import { frameworkVersion } from "./version.js";

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-migrate-"));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

const read = (dir: string, file: string) =>
  readFileSync(path.join(dir, file), "utf8");

describe("migrateProject", () => {
  test("moves the dependency and every import, and leaves every other byte", () => {
    const dir = project({
      "package.json": `{\n  "name": "shop",\n  "devDependencies": {\n    "@itmetsam/samurai-framework":   "^0.22.10",\n    "tsx": "^4.21.0"\n  }\n}\n`,
      "samurai.config.ts": `import { defineConfig } from "@itmetsam/samurai-framework";\nexport default defineConfig({});\n`,
      "tests/cart.spec.ts": `import { expect, test } from '@itmetsam/samurai-framework';\nimport type { Page } from "@itmetsam/samurai-framework/browser";\n// @itmetsam/samurai-framework-extra is someone else's\ntest("x", async () => {});\n`,
      "tests/helpers.js": `const f = await import(\`@itmetsam/samurai-framework\`);\n`,
      "README.md": "Uses @itmetsam/samurai-framework\n",
      "node_modules/@itmetsam/samurai-framework/index.js": `import "@itmetsam/samurai-framework";\n`,
    });

    const changed = migrateProject(dir).sort();

    assert.deepEqual(changed, [
      "package.json",
      "samurai.config.ts",
      path.join("tests", "cart.spec.ts"),
      path.join("tests", "helpers.js"),
    ]);
    assert.equal(
      read(dir, "package.json"),
      `{\n  "name": "shop",\n  "devDependencies": {\n    "@revektory/samurai-framework":   "^${frameworkVersion()}",\n    "tsx": "^4.21.0"\n  }\n}\n`,
    );
    assert.equal(
      read(dir, "tests/cart.spec.ts"),
      `import { expect, test } from '@revektory/samurai-framework';\nimport type { Page } from "@revektory/samurai-framework/browser";\n// @itmetsam/samurai-framework-extra is someone else's\ntest("x", async () => {});\n`,
    );
    assert.equal(
      read(dir, "tests/helpers.js"),
      `const f = await import(\`@revektory/samurai-framework\`);\n`,
    );
    assert.equal(read(dir, "README.md"), "Uses @itmetsam/samurai-framework\n");
    assert.equal(
      read(dir, "node_modules/@itmetsam/samurai-framework/index.js"),
      `import "@itmetsam/samurai-framework";\n`,
    );
  });

  test("lists what it would change without changing it, package.json first", () => {
    const spec = `import { test } from "@itmetsam/samurai-framework";\n`;
    const dir = project({
      "package.json": `{"dependencies":{"@itmetsam/samurai-framework":"0.22.19"}}`,
      "a.config.ts": spec,
      "result/copy.ts": spec,
      "tests/browsers/firefox.spec.ts": spec,
    });
    const files = [
      "package.json",
      "a.config.ts",
      path.join("tests", "browsers", "firefox.spec.ts"),
    ];
    assert.deepEqual(filesToMigrate(dir), files);
    assert.equal(read(dir, "a.config.ts"), spec);
    assert.deepEqual(migrateProject(dir), files);
    assert.deepEqual(filesToMigrate(dir), []);
  });

  test("changes nothing in a project that is already moved, or has no package.json", () => {
    const dir = project({
      "tests/a.spec.ts": `import { test } from "@revektory/samurai-framework";\n`,
    });
    assert.deepEqual(migrateProject(dir), []);
  });
});
