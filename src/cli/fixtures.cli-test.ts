import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { io } from "../testing/cli-io.js";
import { helpOf } from "./commands.js";
import { main } from "./main.js";

const previous = process.cwd();

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-fixtures-cli-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(
    path.join(dir, "samurai.config.ts"),
    `export default { environments: { staging: { baseURL: "http://127.0.0.1:9" } } };\n`,
  );
  mkdirSync(path.join(dir, "fixtures"));
  writeFileSync(
    path.join(dir, "fixtures/paymentsDown.fixture.json"),
    JSON.stringify({
      kind: "network",
      name: "paymentsDown",
      label: "Payments down",
      off: ["staging"],
    }),
  );
  process.chdir(dir);
});

afterEach(() => process.chdir(previous));

describe("samurai fixtures", () => {
  it("lists the fixtures, also as JSON", async () => {
    const human = io();
    assert.equal(await main(["fixtures"], human.target), 0);
    assert.equal(
      human.out(),
      "paymentsDown  Payments down\n    network · test\n",
    );
    const list = io();
    assert.equal(await main(["fixtures", "list", "--json"], list.target), 0);
    const [entry] = JSON.parse(list.out()) as { name: string; made: object }[];
    assert.equal(entry?.name, "paymentsDown");
    assert.deepEqual(entry?.made, {
      kind: "network",
      file: "fixtures/paymentsDown.fixture.json",
    });
  });

  it("refuses a check of a fixture the project does not have or the environment turns off", async () => {
    const unknown = io();
    assert.equal(await main(["fixtures", "check", "order"], unknown.target), 2);
    assert.match(
      unknown.err(),
      /checkFixture\(\): unknown fixture "order"\. Known fixtures: paymentsDown/,
    );
    const off = io();
    assert.equal(
      await main(
        ["fixtures", "check", "paymentsDown", "-e", "staging"],
        off.target,
      ),
      2,
    );
    assert.match(
      off.err(),
      /checkFixture\(\): fixture "paymentsDown" is turned off in staging/,
    );
  });

  it("exits 2 with the help for a check without a name and an unknown action", async () => {
    const bare = io();
    assert.equal(await main(["fixtures", "check"], bare.target), 2);
    assert.match(bare.err(), /takes one fixture name/);
    assert.ok(bare.err().endsWith(helpOf("fixtures")));
    const other = io();
    assert.equal(await main(["fixtures", "remove", "x"], other.target), 2);
    assert.match(other.err(), /Unknown: samurai fixtures remove x/);
  });
});
