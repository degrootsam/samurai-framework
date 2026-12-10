import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { io } from "../testing/cli-io.js";
import { inProjectFolder, person } from "../testing/cli-project.js";
import type { CommandValues } from "./flags.js";
import type { Io } from "./io.js";
import { initCommand } from "./setup.js";

const BIN = "node_modules/@revektory/samurai-framework/bin/samurai.mjs";

/** Runs `samurai init` with programs that only write down what would run; the package manager "installs" the bin */
async function init(
  dir: string,
  positionals: string[],
  values: CommandValues = {},
  extra: Partial<Io> = {},
  codes: number[] = [],
) {
  const sink = io();
  const ran: string[] = [];
  const code = await initCommand(
    { values, positionals },
    { ...sink.target, ...extra },
    async (program, args, cwd) => {
      ran.push(
        [program === process.execPath ? "node" : program, ...args]
          .join(" ")
          .replaceAll(dir, "."),
      );
      mkdirSync(path.join(cwd, path.dirname(BIN)), { recursive: true });
      writeFileSync(path.join(cwd, BIN), "");
      return codes.shift() ?? 0;
    },
  );
  return { code, ran, out: sink.out(), err: sink.err() };
}

describe("samurai init", () => {
  it("only writes the files when nobody can be asked, and says what is next", () =>
    inProjectFolder({}, async (dir) => {
      const { code, ran, out } = await init(dir, ["my shop"]);
      assert.equal(code, 0);
      assert.deepEqual(ran, []);
      assert.match(
        out,
        /Next:\n {2}cd "my shop"\n {2}npm install\n {2}npx samurai install\n {2}npx samurai run\n/,
      );
    }));

  it("in a project of its own, the next step adds the packages it lacks", () =>
    inProjectFolder(
      { "package.json": '{"devDependencies":{"tsx":"^4"}}' },
      async (dir) => {
        const { out } = await init(dir, []);
        assert.match(
          out,
          /npm install --save-dev @revektory\/samurai-framework@\d+\.\d+\.\d+ @modelcontextprotocol\/sdk@1 zod@4\n/,
        );
        assert.doesNotMatch(out, /cd |tsx@|-framework@\S+ tsx/);
      },
    ));

  it("asks for the folder and the site, then installs and runs the example", () =>
    inProjectFolder({}, async (dir) => {
      const { ask, asked } = person("shop", "https://shop.test", true);
      const { code, ran } = await init(dir, [], {}, { ask });
      assert.equal(code, 0);
      assert.equal(asked.length, 3);
      assert.deepEqual(ran, [
        "npm install",
        `node ./shop/${BIN} install`,
        `node ./shop/${BIN} run`,
      ]);
      assert.match(
        readFileSync("shop/samurai.config.ts", "utf8"),
        /baseURL: "https:\/\/shop\.test"/,
      );
    }));

  it("--yes asks nothing and uses the package manager it was started with", () =>
    inProjectFolder({}, async (dir) => {
      const { ask, asked } = person();
      const { ran } = await init(
        dir,
        [],
        { yes: true },
        { ask, env: { npm_config_user_agent: "pnpm/10.1.0 npm/? node/v24" } },
      );
      assert.deepEqual(asked, []);
      assert.match(
        ran[0]!,
        /^pnpm add -D @revektory\/samurai-framework@\S+ tsx @modelcontextprotocol\/sdk@1 zod@4$/,
      );
    }));

  it("stops when the packages cannot be installed, and says how to go on", () =>
    inProjectFolder({}, async (dir) => {
      const { code, ran, err } = await init(
        dir,
        ["shop"],
        { yes: true },
        {},
        [1],
      );
      assert.equal(code, 1);
      assert.equal(ran.length, 1);
      assert.match(err, /could not be installed.*\n {2}cd shop\n/);
    }));

  it("refuses an address that is not one, before it writes anything", () =>
    inProjectFolder({}, async (dir) => {
      await assert.rejects(
        init(dir, ["shop"], { url: "shop" }),
        /--url: "shop" is not an address/,
      );
      assert.throws(() => readFileSync("shop/package.json"));
    }));
});
