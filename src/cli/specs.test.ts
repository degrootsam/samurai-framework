import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { io } from "../testing/cli-io.js";
import { inProjectFolder, person } from "../testing/cli-project.js";
import { main } from "./main.js";
import { recordTarget } from "./record.js";
import { matchSpecs, specToWrite } from "./specs.js";

const API = JSON.stringify(path.resolve("src/api.ts"));
const spec = (...titles: string[]) =>
  `import { test } from ${API};\n${titles.map((t) => `test(${JSON.stringify(t)}, async ({ page }) => {\n});\n`).join("\n")}`;
const PROJECT = {
  "samurai.config.ts": 'export default { srcDir: "./tests" };',
  "tests/login.spec.ts": spec("signs in"),
  "tests/relogin.spec.ts": spec("comes back"),
  "tests/shop/cart.spec.ts": spec("adds", "removes"),
  "tests/admin/cart.spec.ts": spec("lists"),
  "elsewhere.spec.ts": spec("other"),
};
const LOGIN = "tests/login.spec.ts";
const CART = "tests/shop/cart.spec.ts";

describe("samurai run <file>", () => {
  it("picks every spec whose path contains the word", () =>
    inProjectFolder(PROJECT, async () => {
      assert.deepEqual(await matchSpecs(["login"]), [
        LOGIN,
        "tests/relogin.spec.ts",
      ]);
      assert.deepEqual(await matchSpecs(["Shop/"]), [CART]);
      assert.deepEqual(await matchSpecs(["./tests/shop", "cart"]), [
        CART,
        "tests/admin/cart.spec.ts",
      ]);
    }));

  it("takes a whole path as that one file, also outside the test folder", () =>
    inProjectFolder(PROJECT, async (dir) => {
      assert.deepEqual(await matchSpecs([LOGIN]), [LOGIN]);
      assert.deepEqual(await matchSpecs([path.join(dir, LOGIN)]), [LOGIN]);
      assert.deepEqual(await matchSpecs(["elsewhere.spec.ts"]), [
        "elsewhere.spec.ts",
      ]);
    }));

  it("is an error when nothing matches, instead of running everything", () =>
    inProjectFolder(PROJECT, async () => {
      const sink = io();
      assert.equal(await main(["run", "nope"], sink.target), 2);
      assert.match(
        sink.err(),
        /No spec file matches "nope"\. Spec files:\n {2}tests\/admin/,
      );
    }));

  it("selects in samurai list, with --file next to it", () =>
    inProjectFolder(PROJECT, async () => {
      const sink = io();
      const argv = ["list", "shop", "--file", LOGIN];
      assert.equal(await main(argv, sink.target), 0, sink.err());
      assert.match(sink.out(), /signs in/);
      assert.match(sink.out(), /adds/);
      assert.doesNotMatch(sink.out(), /comes back|lists/);
    }));
});

describe("specToWrite", () => {
  const write = (name: string) => specToWrite(name, io().target);

  it("finds a spec by its whole name, never by a part of it", () =>
    inProjectFolder(PROJECT, async () => {
      assert.equal(await write("login"), LOGIN);
      assert.equal(await write("shop/cart"), CART);
      assert.equal(await write("log"), "tests/log.spec.ts");
      assert.equal(await write("any/path.spec.ts"), "any/path.spec.ts");
    }));

  it("refuses a name two specs have, or asks which", () =>
    inProjectFolder(PROJECT, async () => {
      await assert.rejects(write("cart"), /the name of 2 spec files/);
      const { ask } = person(CART);
      assert.equal(await specToWrite("cart", { ...io().target, ask }), CART);
    }));
});

describe("samurai record", () => {
  const target = async (
    positionals: string[],
    values = {},
    ...answers: string[]
  ) => {
    const sink = io();
    const { ask, asked } = person(...answers);
    const found = await recordTarget(
      { positionals, values, argv: ["record", ...positionals] },
      { ...sink.target, ...(answers.length > 0 && { ask }) },
    );
    return { found, asked, out: sink.out() };
  };

  it("reads the spec and the title", () =>
    inProjectFolder(PROJECT, async () => {
      assert.deepEqual((await target(["login", "signs out"])).found, {
        file: LOGIN,
        create: "signs out",
      });
      assert.deepEqual((await target(["login"], { test: "0" })).found, {
        file: LOGIN,
        test: 0,
      });
      await assert.rejects(target(["login", "signs", "out"]), /"signs out"/);
      await assert.rejects(target(["login", "a"], { new: "b" }), /not two/);
      await assert.rejects(target([]), /Which spec\? For example/);
    }));

  it("asks for what is missing, and prints the line that asks nothing", () =>
    inProjectFolder(PROJECT, async () => {
      const added = await target([], {}, CART, "new", "empties");
      assert.deepEqual(added.found, { file: CART, create: "empties" });
      assert.equal(added.out, `Same as: samurai record ${CART} empties\n`);
      const existing = await target(["shop/cart"], {}, "1");
      assert.deepEqual(existing.found, { file: CART, test: 1 });
      assert.deepEqual(existing.asked, ["Which test?"]);
      assert.deepEqual((await target([], {}, "new", "pay", "pays")).found, {
        file: "tests/pay.spec.ts",
        create: "pays",
      });
    }));

  it("asks nothing for a spec with one test", () =>
    inProjectFolder(PROJECT, async () => {
      const { found, asked, out } = await target(["login"], {}, "unused");
      assert.deepEqual(found, { file: LOGIN });
      assert.deepEqual(asked, []);
      assert.equal(out, "");
    }));
});
