import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CommanderError } from "commander";
import { io } from "../testing/cli-io.js";
import {
  COMMANDS,
  flagsOf,
  helpOf,
  readCommandLine,
  type CommandName,
} from "./commands.js";

const NAMES = Object.keys(COMMANDS) as CommandName[];
const read = (...argv: string[]) => readCommandLine(argv, io().target);

describe("the command line", () => {
  it("runs the tests when no command is given", () => {
    for (const argv of [[], ["--grep", "x"], ["-e", "dev"]])
      assert.equal(read(...argv)?.command, "run");
  });

  it("has short flags", () => {
    assert.deepEqual(
      read("run", "login", "-e", "dev", "-g", "x", "-b", "chrome", "-w", "2"),
      {
        command: "run",
        positionals: ["login"],
        values: { env: "dev", grep: "x", browser: ["chrome"], workers: "2" },
        ignored: [],
        argv: "run login -e dev -g x -b chrome -w 2".split(" "),
      },
    );
  });

  // The cloud runner starts whichever framework version a customer has, and the MCP server starts its own: these
  // exact lines must keep working
  it("still reads what the cloud runner, the MCP server and existing scripts type", () => {
    assert.deepEqual(
      read(
        "run",
        "--env=staging",
        "--json",
        "--headless",
        "--group=smoke",
        "--file=tests/a.spec.ts",
        "--browser=firefox",
      )?.values,
      {
        env: "staging",
        json: true,
        headless: true,
        group: ["smoke"],
        file: ["tests/a.spec.ts"],
        browser: ["firefox"],
      },
    );
    for (const [line, values] of [
      ["list --json --env dev --grep x", { json: true, env: "dev", grep: "x" }],
      [
        "flow run checkout --env dev --no-headless",
        { env: "dev", headless: false },
      ],
      [
        "flow run --all --allow-unsupported",
        { all: true, "allow-unsupported": true },
      ],
      ["record a.spec.ts --new t --at 2", { new: "t", at: "2" }],
      ["plan goal --out p.md --force", { out: "p.md", force: true }],
      [
        "generate goal --file a.spec.ts --test 1 --continue-at 2",
        { file: ["a.spec.ts"], test: "1", "continue-at": "2" },
      ],
      ["browsers uninstall --unused", { unused: true }],
      ["browsers uninstall chrome --build 1", { build: "1" }],
      [
        "mcp --secret A --secret B --yes-origin https://a.test",
        { secret: ["A", "B"], "yes-origin": ["https://a.test"] },
      ],
      ["init shop", {}],
      ["migrate", {}],
    ] as const) {
      const seen = read(...line.split(" "));
      assert.deepEqual(seen?.values, values, line);
      assert.deepEqual(seen?.ignored, [], line);
    }
  });

  it("accepts a flag another command uses, and says that it does nothing here", () => {
    assert.deepEqual(read("list", "--headless")?.ignored, ["headless"]);
  });

  it("suggests what an unknown command or flag could be", () => {
    for (const [argv, hint] of [
      [["rnu"], /Did you mean run\?/],
      [["run", "--grp", "x"], /Did you mean --grep\?/],
    ] as const) {
      const sink = io();
      assert.throws(
        () => readCommandLine([...argv], sink.target),
        CommanderError,
      );
      assert.match(sink.err(), hint);
      assert.equal(sink.out(), "");
    }
  });

  it("refuses a flag without its value instead of eating the next flag", () => {
    assert.throws(() => read("run", "--env", "--json"), /--env needs a value/);
    assert.throws(() => read("run", "-e", "--json"), /-e needs a value/);
    assert.equal(read("run", "--grep=--json")?.values.grep, "--json");
  });

  it("gives every command a help of its own", () => {
    for (const name of NAMES) {
      assert.match(helpOf(), new RegExp(`^ {2}${name} `, "m"));
      const help = helpOf(name);
      assert.match(help, new RegExp(`Usage: samurai ${name}`));
      for (const flag of flagsOf(name)) assert.ok(help.includes(flag), flag);
    }
  });
});

describe("the reference pages", () => {
  for (const page of ["guides/reference/cli.md", "wiki/Command-line.md"])
    it(`${page} names every command and its flags`, () => {
      const text = readFileSync(page, "utf8");
      for (const name of NAMES) {
        const start = text.search(new RegExp(`^## \`samurai ${name}\\b`, "m"));
        assert.notEqual(start, -1, `${page} has no "## samurai ${name}"`);
        const rest = text.slice(start + 3);
        const end = rest.search(/^## /m);
        const section = end === -1 ? rest : rest.slice(0, end);
        for (const flag of flagsOf(name))
          assert.ok(
            section.includes(flag),
            `${page}: the section of samurai ${name} does not name ${flag}`,
          );
      }
    });
});
