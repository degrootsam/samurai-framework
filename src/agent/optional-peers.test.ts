import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(import.meta.dirname, "..");

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* sources(full);
    else if (
      name.endsWith(".ts") &&
      !/\.(test|browser-test|cli-test)\.ts$/.test(name)
    )
      yield full;
  }
}

const inFolder = (file: string, folder: string) =>
  file.startsWith(path.join(SRC, folder) + path.sep);

/** The source files outside `folders` (and the test helpers, which are not part of the build) that import `peers` */
function importersOutside(folders: string[], peers: string): string[] {
  const pattern = new RegExp(
    `from\\s+["'](${peers})(\\/[^"']*)?["']|import\\(\\s*["'](${peers})`,
  );
  return [...sources(SRC)]
    .filter((file) => !folders.some((folder) => inFolder(file, folder)))
    .filter((file) => !inFolder(file, "testing"))
    .filter((file) => pattern.test(readFileSync(file, "utf8")));
}

test("only src/agent and src/mcp import ai or zod, so the framework loads without them", () => {
  assert.deepEqual(importersOutside(["agent", "mcp"], "ai|zod"), []);
});

test("only src/mcp imports the MCP SDK, so the other commands load without it", () => {
  assert.deepEqual(importersOutside(["mcp"], "@modelcontextprotocol/sdk"), []);
});
