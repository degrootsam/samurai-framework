import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

  test("never holds the package managers' caches a CI job keeps in the project", () => {
    assert.equal(isBlocked([".cache"], []), true);
    assert.equal(isBlocked(["a", ".cache", "x"], []), true);
    assert.equal(isBlocked([".npm"], []), true);
    assert.equal(isBlocked([".pnpm-store"], []), true);
    assert.equal(isBlocked([".yarn", "cache"], []), true);
    assert.equal(isBlocked([".yarn", "unplugged", "x"], []), true);
    // Yarn's own copy and plugins are what a frozen install needs
    assert.equal(isBlocked([".yarn", "releases", "yarn.cjs"], []), false);
    assert.equal(isBlocked(["tests", "cache", "a.spec.ts"], []), false);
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

const project = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "publish-"));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
};

describe("what a publish leaves out of a project", () => {
  test("an npm cache in .cache/npm, with its long paths, is left out and the rest packs", async () => {
    const deep = `.cache/npm/_cacache/content-v2/sha512/00/aa/${"cdf7".repeat(31)}`;
    assert.ok(deep.length > 160);
    const dir = project({
      "samurai.config.ts": "export default {};",
      "tests/a.spec.ts": "test('a')",
      [deep]: "cached",
      ".npm/_cacache/index": "cached",
    });
    const { files, skipped } = await collectProject(dir);
    assert.deepEqual(
      files.map((f) => f.path),
      ["samurai.config.ts", "tests/a.spec.ts"],
    );
    assert.deepEqual(skipped, [".cache", ".npm"]);
    assert.ok(compress(await readFiles(files)).length > 0);
  });

  test("honours the project's .gitignore files: folders, globs, `!`, anchors and nested files", async () => {
    const dir = project({
      ".gitignore":
        "# built\ndist/\n*.log\n!keep.log\n/root-only.txt\ncoverage\n",
      "dist/a.js": "x",
      "a.log": "x",
      "keep.log": "x",
      "root-only.txt": "x",
      "tests/root-only.txt": "x",
      "tests/coverage/c.json": "x",
      "tests/a.spec.ts": "x",
      "tests/.gitignore": "*.tmp\n",
      "tests/b.tmp": "x",
      "b.tmp": "x",
    });
    const { files } = await collectProject(dir);
    assert.deepEqual(
      files.map((f) => f.path),
      [
        ".gitignore",
        "b.tmp",
        "keep.log",
        "tests/.gitignore",
        "tests/a.spec.ts",
        "tests/root-only.txt",
      ],
    );
  });

  test("a folder-only rule leaves a file of that name in; ** reaches any depth", async () => {
    const dir = project({
      ".gitignore": "out/\nfixtures/**/*.mp4\n",
      out: "a file called out",
      "fixtures/a/b/v.mp4": "x",
      "fixtures/a/b/v.json": "x",
    });
    const { files } = await collectProject(dir);
    assert.deepEqual(
      files.map((f) => f.path),
      [".gitignore", "fixtures/a/b/v.json", "out"],
    );
  });

  test("honours the .gitignore files above the project up to the repository root", async () => {
    const repo = project({
      ".gitignore": "apps/e2e/generated/\n*.secret\n",
      "apps/e2e/samurai.config.ts": "x",
      "apps/e2e/generated/g.ts": "x",
      "apps/e2e/a.secret": "x",
    });
    mkdirSync(join(repo, ".git"));
    const { files } = await collectProject(join(repo, "apps", "e2e"));
    assert.deepEqual(
      files.map((f) => f.path),
      ["samurai.config.ts"],
    );
  });

  test("outside a repository the folders above the project say nothing", async () => {
    const outer = project({
      ".gitignore": "*.ts\n",
      "e2e/samurai.config.ts": "x",
    });
    const { files } = await collectProject(join(outer, "e2e"));
    assert.deepEqual(
      files.map((f) => f.path),
      ["samurai.config.ts"],
    );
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

  test("a path over 100 bytes goes into the prefix field", () => {
    const long = `${"d".repeat(60)}/${"e".repeat(60)}/file.ts`;
    const entry = tarEntry(long, Buffer.from("x"), false);
    assert.equal(entry.length, 3);
    assert.equal(
      entry[0]!.subarray(0, 12).toString().replace(/\0/g, ""),
      "file.ts",
    );
  });

  test("a path ustar cannot hold gets a pax header, and tar reads it back", () => {
    const long = `tests/${"n".repeat(120)}.spec.ts`;
    const deep = `${"d/".repeat(90)}a.spec.ts`;
    const tar = zstdDecompressSync(
      compress([
        {
          file: { path: long, full: "", executable: false },
          body: Buffer.from("one"),
        },
        {
          file: { path: deep, full: "", executable: true },
          body: Buffer.from("two"),
        },
      ]),
    );
    const dir = mkdtempSync(join(tmpdir(), "publish-tar-"));
    writeFileSync(join(dir, "a.tar"), tar);
    const listed = execFileSync("tar", ["-tf", join(dir, "a.tar")], {
      encoding: "utf8",
    });
    assert.deepEqual(listed.trim().split("\n"), [long, deep]);
    execFileSync("tar", ["-xf", "a.tar"], { cwd: dir });
    assert.equal(readFileSync(join(dir, long), "utf8"), "one");
    assert.equal(readFileSync(join(dir, deep), "utf8"), "two");
  });
});
