import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { io } from "../testing/cli-io.js";
import { inProjectFolder, person } from "../testing/cli-project.js";
import { askEnvironment, Cancelled, quoted, showSame } from "./ask.js";
import { main } from "./main.js";
import { terminalAsk } from "./prompt.js";

const TWO = {
  "samurai.config.ts":
    "export default { srcDir: './tests', environments: { dev: {}, staging: {} } };",
};

describe("terminalAsk", () => {
  const yes = { stdin: { isTTY: true }, stdout: { isTTY: true } };

  it("asks only a person: both ends a terminal, no CI, no SAMURAI_NO_INPUT", () => {
    assert.ok(terminalAsk({}, yes));
    assert.ok(terminalAsk({ CI: "false" }, yes));
    for (const [env, terminal] of [
      [{}, { stdin: {}, stdout: { isTTY: true } }],
      [{}, { stdin: { isTTY: true }, stdout: {} }],
      [{ CI: "true" }, yes],
      [{ SAMURAI_NO_INPUT: "1" }, yes],
    ] as const)
      assert.equal(terminalAsk(env, terminal), undefined);
  });
});

describe("showSame", () => {
  it("prints the command line that asks nothing, quoted for a shell", () => {
    const sink = io();
    showSame(sink.target, ["record", "-e", "dev"], ["login", "signs in"]);
    assert.equal(
      sink.out(),
      'Same as: samurai record -e dev login "signs in"\n',
    );
    assert.equal(quoted("it's $5"), "'it'\\''s $5'");
  });

  it("prints nothing when nothing was asked", () => {
    const sink = io();
    showSame(sink.target, ["run"], []);
    assert.equal(sink.out(), "");
  });
});

describe("askEnvironment", () => {
  it("asks when the config has several and no default", () =>
    inProjectFolder(TWO, async () => {
      const { ask, asked } = person("staging");
      assert.equal(
        await askEnvironment({}, { ...io().target, ask }),
        "staging",
      );
      assert.deepEqual(asked, ["Which environment?"]);
    }));

  it("asks nothing when one is given, one is the default or nobody is there", async () => {
    const { ask, asked } = person();
    await inProjectFolder(TWO, async () => {
      const target = { ...io().target, ask };
      await askEnvironment({ env: "dev" }, target);
      await askEnvironment({}, { ...target, env: { SAMURAI_ENV: "dev" } });
      assert.equal(await askEnvironment({}, io().target), undefined);
    });
    await inProjectFolder(
      {
        "samurai.config.ts":
          "export default { environments: { dev: {}, b: {} }, defaultEnvironment: 'dev' };",
      },
      () => askEnvironment({}, { ...io().target, ask }),
    );
    assert.deepEqual(asked, []);
  });
});

describe("main and questions", () => {
  it("--json and --no-input never ask", () =>
    inProjectFolder(TWO, async () => {
      for (const flag of ["--json", "--no-input"]) {
        const { ask, asked } = person();
        const sink = io();
        assert.equal(await main(["list", flag], { ...sink.target, ask }), 2);
        assert.match(sink.err(), /No environment chosen\. Available: dev/);
        assert.deepEqual(asked, []);
      }
    }));

  it("exits 130 when the person cancels", () =>
    inProjectFolder(TWO, async () => {
      const { ask } = person();
      const sink = io();
      const select = () => Promise.reject(new Cancelled());
      const target = { ...sink.target, ask: { ...ask, select } };
      assert.equal(await main(["list"], target), 130);
      assert.equal(sink.err(), "");
    }));
});
