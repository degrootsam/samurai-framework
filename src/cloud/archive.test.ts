import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { zstdDecompressSync } from "node:zlib";
import {
  biggestParts,
  collectProject,
  compress,
  ignoreRules,
  isBlocked,
  manifestOf,
  readFiles,
  tarEntry,
} from "./archive.js";

describe("what a snapshot leaves out", () => {
  test("never holds .git, node_modules, .env files or the framework's folders", () => {
    assert.equal(isBlocked([".git", "config"], []), true);
    assert.equal(isBlocked(["a", "node_modules", "x.js"], []), true);
    assert.equal(isBlocked([".env.local"], []), true);
    assert.equal(isBlocked(["result", "run-1.json"], []), true);
    assert.equal(isBlocked(["browsers", "chrome"], []), true);
    assert.equal(isBlocked(["tests", "a.spec.ts"], []), false);
    // a file called `result` at the root is a file
    assert.equal(isBlocked(["result"], []), false);
  });

  test(".samuraiignore names files and folders, with comments and trailing slashes", () => {
    const rules = ignoreRules("# videos\nfixtures/videos/\n./big.bin\n\n");
    assert.deepEqual(rules, ["fixtures/videos", "big.bin"]);
    assert.equal(isBlocked(["fixtures", "videos", "a.mp4"], rules), true);
    assert.equal(isBlocked(["big.bin"], rules), true);
    assert.equal(isBlocked(["fixtures", "videosx"], rules), false);
  });

  test("names the biggest folders to leave out", () => {
    const m = [
      { path: "fixtures/videos/a.mp4", size: 40, sha256: "a" },
      { path: "fixtures/videos/b.mp4", size: 1, sha256: "b" },
      { path: "tests/a.spec.ts", size: 5, sha256: "c" },
      { path: "samurai.config.ts", size: 2, sha256: "d" },
    ];
    assert.deepEqual(biggestParts(m, 2), [
      { name: "fixtures/videos", bytes: 41 },
      { name: "tests", bytes: 5 },
    ]);
  });
});

describe("the archive", () => {
  test("is a tar in zstd that holds each file once with its bytes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "publish-"));
    mkdirSync(join(dir, "tests"));
    mkdirSync(join(dir, "node_modules"));
    writeFileSync(join(dir, "samurai.config.ts"), "export default {};");
    writeFileSync(join(dir, "tests", "a.spec.ts"), "test('a')");
    writeFileSync(join(dir, "node_modules", "x.js"), "no");
    writeFileSync(join(dir, ".env"), "SECRET=1");
    const { files, skipped } = await collectProject(dir);
    assert.deepEqual(
      files.map((f) => f.path),
      ["samurai.config.ts", "tests/a.spec.ts"],
    );
    assert.deepEqual(skipped, [".env", "node_modules"]);
    const read = await readFiles(files);
    const tar = zstdDecompressSync(compress(read));
    assert.equal(tar.subarray(0, 17).toString(), "samurai.config.ts");
    assert.equal(tar.includes("test('a')"), true);
    assert.equal(tar.includes("SECRET"), false);
    assert.equal(manifestOf(read)[0]!.size, 18);
    // the same files make the same archive: the content address does not move
    assert.equal(compress(read).equals(compress(read)), true);
  });

  test("a path over 100 bytes goes into the prefix field, one that cannot is refused", () => {
    const long = `${"d".repeat(60)}/${"e".repeat(60)}/file.ts`;
    const [header] = tarEntry(long, Buffer.from("x"), false);
    assert.equal(
      header!.subarray(0, 12).toString().replace(/\0/g, ""),
      "file.ts",
    );
    assert.throws(() => tarEntry("x".repeat(300), Buffer.from("x"), false));
  });
});
