import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readRun, refuseUnknownOption } from "./cloud-args.js";

const CLOUD_FLAGS = ["--env", "--group", "--browser", "--runs-on", "--publish"];

describe("the command line of samurai cloud", () => {
  it("refuses an unknown option, with the nearest one it knows", () => {
    assert.throws(
      () =>
        refuseUnknownOption(["run", "--enviroment", "staging"], CLOUD_FLAGS),
      {
        message:
          "Unknown option --enviroment. Did you mean --env? See samurai cloud run --help.",
      },
    );
    assert.throws(
      () => refuseUnknownOption(["publish", "--publsh=1"], CLOUD_FLAGS),
      {
        message:
          "Unknown option --publsh. Did you mean --publish? See samurai cloud publish --help.",
      },
    );
  });

  it("lets known options and their values pass, and stops at --", () => {
    refuseUnknownOption(
      ["run", "--env", "--weird", "-b", "chrome", "--wait", "--json"],
      CLOUD_FLAGS,
    );
    refuseUnknownOption(
      ["run", "--env=staging", "--", "--whatever"],
      CLOUD_FLAGS,
    );
    refuseUnknownOption(["run", "--help"], CLOUD_FLAGS);
  });

  it("refuses a value a flag does not take", () => {
    assert.throws(() => readRun({ env: "staging", "runs-on": "cloud" }), {
      message: "--runs-on takes hosted or company, not “cloud”.",
    });
    assert.throws(() => readRun({ env: "staging", browser: ["safari"] }), {
      message: "--browser takes chrome or firefox, not “safari”.",
    });
  });

  it("refuses Firefox on hosted runners, which run Chrome only (board RunsOnAuto)", () => {
    assert.throws(
      () =>
        readRun({
          env: "staging",
          "runs-on": "hosted",
          browser: ["chrome", "firefox"],
        }),
      {
        message:
          "SAMURAI’s hosted runners run Chrome only. Use --runs-on company for Firefox.",
      },
    );
    // without --runs-on the cloud sends a Firefox run to the company's runners
    assert.deepEqual(
      readRun({ env: "staging", browser: ["firefox"] }).browsers,
      ["firefox"],
    );
  });

  it("sends no target without --runs-on, and the one named with it", () => {
    assert.equal(readRun({ env: "staging" }).target, undefined);
    assert.equal(
      readRun({ env: "staging", "runs-on": "company" }).target,
      "any-company-runner",
    );
    assert.equal(
      readRun({ env: "staging", "runs-on": "hosted" }).target,
      "hosted",
    );
  });

  it("reads a run without --env, which the command answers once it knows the environments", () => {
    assert.deepEqual(readRun({ "runs-on": "hosted", wait: true }), {
      target: "hosted",
      publish: false,
      wait: true,
    });
  });
});
