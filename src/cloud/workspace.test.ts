import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readFiles } from "./archive.js";
import { globTest, WORKSPACE_DIR, workspaceFiles } from "./workspace.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ws-"));
  mkdirSync(join(dir, ".git"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const published = async (project: string) =>
  Object.fromEntries(
    (await readFiles(await workspaceFiles(join(dir, project)))).map(
      ({ file, body }) => [file.path, body.toString()],
    ),
  );

test("a workspace member's publish carries the workspace's lockfile, root manifest, settings and other members, and its own place", async () => {
  write({
    "package.json": JSON.stringify({ workspaces: ["packages/*", "apps/**"] }),
    "bun.lock": "{lock}",
    "bunfig.toml": "[install]\n",
    "patches/dep@1.0.0.patch": "diff",
    "packages/e2e/package.json": "{e2e}",
    "packages/e2e/a.spec.ts": "",
    "packages/ui/package.json": "{ui}",
    "packages/notes/readme.md": "no package.json: no member",
    "apps/web/site/package.json": "{site}",
    "packages/ui/node_modules/x/package.json": "{}",
  });
  const files = await published("packages/e2e");
  assert.deepEqual(
    Object.keys(files).sort(),
    [
      "apps/web/site/package.json",
      "bun.lock",
      "bunfig.toml",
      "package.json",
      "packages/ui/package.json",
      "patches/dep@1.0.0.patch",
      "workspace.json",
    ].map((p) => `${WORKSPACE_DIR}/${p}`),
  );
  assert.deepEqual(JSON.parse(files[`${WORKSPACE_DIR}/workspace.json`]!), {
    project: "packages/e2e",
  });
  assert.equal(files[`${WORKSPACE_DIR}/bun.lock`], "{lock}");
});

test("pnpm's workspace file names the members, and settings lose the lines that hold a credential", async () => {
  write({
    "package.json": "{}",
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    "pnpm-workspace.yaml":
      "packages:\n  - 'tests/*'\n  - \"!tests/skip\"\n\ncatalog: {}\n",
    ".npmrc":
      "registry=https://npm.example.com/\n//npm.example.com/:_authToken=npm_secret123\n//other/:_authToken=${NPM_TOKEN}\n",
    "tests/e2e/package.json": "{}",
    "tests/skip/package.json": "{}",
  });
  const files = await published("tests/e2e");
  assert.ok(
    !Object.keys(files).includes(`${WORKSPACE_DIR}/tests/skip/package.json`),
  );
  assert.equal(
    files[`${WORKSPACE_DIR}/.npmrc`],
    "registry=https://npm.example.com/\n//other/:_authToken=${NPM_TOKEN}\n",
  );
  assert.ok(!JSON.stringify(files).includes("npm_secret123"));
});

test("nothing extra for a project with its own lockfile, one with none above it, or one that is no member", async () => {
  write({
    "own/package.json": "{}",
    "own/package-lock.json": "{}",
    "loose/package.json": "{}",
  });
  assert.deepEqual(await workspaceFiles(join(dir, "own")), []);
  assert.deepEqual(await workspaceFiles(join(dir, "loose")), []);
  write({
    "yarn.lock": "",
    "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
  });
  assert.deepEqual(await workspaceFiles(join(dir, "loose")), []);
});

test("workspace globs", () => {
  assert.equal(globTest("packages/*").test("packages/a"), true);
  assert.equal(globTest("packages/*").test("packages/a/b"), false);
  assert.equal(globTest("apps/**").test("apps/x/y"), true);
  assert.equal(globTest("./tools/e2e/").test("tools/e2e"), true);
  assert.equal(globTest("**/e2e").test("a/b/e2e"), true);
  assert.equal(globTest("pkg.v1").test("pkgxv1"), false);
});
