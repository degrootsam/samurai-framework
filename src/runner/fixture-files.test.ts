import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import {
  optionsIn,
  parseFixtureFile,
  readFixtureFiles,
} from "./fixture-files.js";

const FILE = "/p/fixtures/paymentsDown.fixture.json";
const parse = (value: unknown, file = FILE) =>
  parseFixtureFile(file, JSON.stringify(value));
const valid = {
  kind: "network",
  name: "paymentsDown",
  label: "Payment provider down",
  options: { rules: [{ url: "**/pay", action: "abort" }] },
  environments: { staging: { rules: [] } },
  off: ["production"],
};

describe("parseFixtureFile", () => {
  test("reads a network fixture with its environments and where it is off", () => {
    const fixture = parse(valid);
    assert.equal(fixture.kind, "network");
    assert.equal(fixture.name, "paymentsDown");
    assert.equal(fixture.label, "Payment provider down");
    assert.deepEqual(fixture.off, ["production"]);
    assert.deepEqual(fixture.environments, { staging: { rules: [] } });
    assert.equal(fixture.file, FILE);
  });

  test("fills in what a file leaves out", () => {
    const fixture = parse({ kind: "network", name: "paymentsDown" });
    assert.deepEqual(fixture.options, {});
    assert.deepEqual(fixture.environments, {});
    assert.deepEqual(fixture.off, []);
    assert.equal("label" in fixture, false);
  });

  test("refuses what it cannot run, naming the file", () => {
    const cases: [unknown, RegExp][] = [
      [[], /paymentsDown\.fixture\.json: must hold a JSON object/],
      [{ ...valid, kind: undefined }, /needs a "kind"/],
      [
        { ...valid, kind: "auth" },
        /kind "auth" is not supported by this version/,
      ],
      [{ ...valid, kind: "api-seed" }, /kind "api-seed" is not supported/],
      [
        { ...valid, kind: "browser" },
        /unknown kind "browser" \(known: network\)/,
      ],
      [{ ...valid, name: "Payments" }, /"name" must match/],
      [{ ...valid, name: "other" }, /must be named other\.fixture\.json/],
      [{ ...valid, label: 3 }, /"label" must be a string/],
      [{ ...valid, scope: "worker" }, /"scope" can only be "test"/],
      [{ ...valid, options: [] }, /"options" must be an object/],
      [
        { ...valid, environments: { dev: 1 } },
        /"environments\.dev" must be an object/,
      ],
      [{ ...valid, off: "production" }, /"off" must be a list/],
      [{ ...valid, extra: true }, /unknown key "extra"/],
    ];
    for (const [value, message] of cases)
      assert.throws(() => parse(value), message);
    assert.throws(
      () => parseFixtureFile(FILE, "{ nope"),
      /paymentsDown\.fixture\.json: is not valid JSON/,
    );
  });
});

describe("readFixtureFiles", () => {
  test("reads every fixture file of the folder, by name, and nothing else", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fixture-files-"));
    for (const name of ["zeta", "alpha"])
      writeFileSync(
        path.join(dir, `${name}.fixture.json`),
        JSON.stringify({ kind: "network", name }),
      );
    writeFileSync(path.join(dir, "notes.json"), "{}");
    mkdirSync(path.join(dir, "data"));
    assert.deepEqual(
      readFixtureFiles(dir).map((one) => one.name),
      ["alpha", "zeta"],
    );
  });

  test("a folder that does not exist has no fixtures", () => {
    assert.deepEqual(readFixtureFiles(path.join(os.tmpdir(), "none-here")), []);
  });
});

describe("optionsIn", () => {
  test("the environment's values win, key by key", () => {
    const fixture = parse({
      kind: "network",
      name: "paymentsDown",
      options: { rules: [1], har: "x" },
      environments: { staging: { rules: [2] } },
    });
    assert.deepEqual(optionsIn(fixture, "staging"), { rules: [2], har: "x" });
    assert.deepEqual(optionsIn(fixture, "dev"), { rules: [1], har: "x" });
  });
});
