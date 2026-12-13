import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { testCase } from "../testing/reporter-setup.js";
import {
  parseQuarantine,
  QUARANTINE_FILE,
  quarantineCheck,
  readQuarantine,
} from "./quarantine.js";

const project = () => mkdtempSync(path.join(tmpdir(), "samurai-quarantine-"));

describe("quarantine file", () => {
  it("is empty when the project has no quarantine file", async () => {
    assert.deepEqual(await readQuarantine(project()), new Set());
  });

  it("reads the ids of the listed tests, with or without since and note", async () => {
    const dir = project();
    writeFileSync(
      path.join(dir, QUARANTINE_FILE),
      JSON.stringify({
        tests: [
          {
            id: "login.spec.ts::Login > signs in",
            since: "2026-12-14",
            note: "times out on staging",
          },
          { id: "cart/add.spec.ts::adds" },
        ],
      }),
    );
    assert.deepEqual(
      await readQuarantine(dir),
      new Set(["login.spec.ts::Login > signs in", "cart/add.spec.ts::adds"]),
    );
  });

  it("refuses text that is not JSON, naming the file", async () => {
    const dir = project();
    writeFileSync(path.join(dir, QUARANTINE_FILE), "{ tests: [");
    await assert.rejects(readQuarantine(dir), (error: Error) => {
      assert.match(error.message, /^samurai\.quarantine\.json: not valid JSON/);
      return true;
    });
  });

  it("refuses a file without a tests array", () => {
    for (const text of ["[]", "null", "{}", '{"tests":{}}'])
      assert.throws(
        () => parseQuarantine(text),
        /samurai\.quarantine\.json: must be an object with a "tests" array/,
        text,
      );
  });

  it("refuses an entry without a text id, or with a since or note that is not text, naming the entry", () => {
    assert.throws(
      () => parseQuarantine('{"tests":["a.spec.ts::a"]}'),
      /tests\[0\] must be an object with an "id"/,
    );
    assert.throws(
      () => parseQuarantine('{"tests":[{"id":"a.spec.ts::a"},{"id":""}]}'),
      /tests\[1\]\.id must be the test's id/,
    );
    assert.throws(
      () => parseQuarantine('{"tests":[{"id":"a.spec.ts::a","since":1}]}'),
      /tests\[0\]\.since must be a date as text/,
    );
    assert.throws(
      () => parseQuarantine('{"tests":[{"id":"a.spec.ts::a","note":true}]}'),
      /tests\[0\]\.note must be text/,
    );
  });

  it("matches a test by its id relative to srcDir", () => {
    const check = quarantineCheck(
      new Set(["cart/add.spec.ts::Cart > adds"]),
      "/work/specs",
    );
    assert.equal(
      check(testCase("/work/specs/cart/add.spec.ts", "Cart > adds")),
      true,
    );
    assert.equal(
      check(testCase("/work/specs/cart/add.spec.ts", "Cart > removes")),
      false,
    );
    assert.equal(
      check(testCase("/work/specs/add.spec.ts", "Cart > adds")),
      false,
    );
  });
});
