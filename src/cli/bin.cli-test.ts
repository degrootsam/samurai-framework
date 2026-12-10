import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

const bin = path.resolve(import.meta.dirname, "../../bin/samurai.mjs");

/** A project folder, with its own copy of the framework when `local` is given (its CLI prints `local`) */
function project(local?: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-bin-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  if (local !== undefined) {
    const copy = path.join(dir, "node_modules/@revektory/samurai-framework");
    mkdirSync(path.join(copy, "bin"), { recursive: true });
    writeFileSync(
      path.join(copy, "package.json"),
      '{"name":"@revektory/samurai-framework","version":"9.9.9","type":"module","exports":{"./package.json":"./package.json"}}',
    );
    writeFileSync(
      path.join(copy, "bin/samurai.mjs"),
      `process.stdout.write(${JSON.stringify(local)} + " " + process.argv.slice(2).join(" "));\nprocess.exit(0);\n`,
    );
  }
  return dir;
}

const run = (cwd: string, ...args: string[]) =>
  execFileSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });

describe("the samurai binary", () => {
  it("hands over to the project's own framework, so specs and the runner share one copy", () => {
    assert.equal(
      run(project("local"), "list", "--grep", "x"),
      "local list --grep x",
    );
  });

  it("runs itself in a folder without a framework of its own", () => {
    assert.match(run(project(), "--version"), /^\d+\.\d+\.\d+/);
  });

  // `npx -p @revektory/samurai-framework samurai init` installs the package and not its optional peer tsx
  describe("without tsx", () => {
    /** Makes every import of tsx fail the way it does when the package is not there */
    const hideTsx = `data:text/javascript,${encodeURIComponent(`
      import { registerHooks } from "node:module";
      registerHooks({
        resolve(specifier, context, next) {
          if (specifier.startsWith("tsx"))
            throw Object.assign(new Error("no tsx"), { code: "ERR_MODULE_NOT_FOUND" });
          return next(specifier, context);
        },
      });
    `)}`;
    const runBare = (cwd: string, ...args: string[]) =>
      spawnSync(process.execPath, ["--import", hideTsx, bin, ...args], {
        cwd,
        encoding: "utf8",
      });
    const empty = () => mkdtempSync(path.join(tmpdir(), "samurai-empty-"));

    it("scaffolds a project", () => {
      const dir = empty();
      const { status, stderr } = runBare(dir, "init");
      assert.equal(status, 0, stderr);
      assert.ok(existsSync(path.join(dir, "samurai.config.ts")));
    });

    it("migrates a project", () => {
      const dir = empty();
      writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
      const { status, stderr } = runBare(dir, "migrate");
      assert.equal(status, 0, stderr);
    });

    it("says what to install when a command loads specs", () => {
      const { status, stderr } = runBare(empty(), "list");
      assert.equal(status, 2);
      assert.match(stderr, /npm install --save-dev tsx/);
    });
  });
});
