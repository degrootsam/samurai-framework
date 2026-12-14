import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LocatorSpec } from "../../steps/model.js";
import { parseSpec } from "../../steps/parse.js";
import { StepRecorder } from "../recording.js";
import { limitedTo, stepBrowsers } from "./step-browsers.js";

test("stepBrowsers: every browser or none is undefined, a subset with the run's browser is kept", () => {
  assert.equal(stepBrowsers(undefined, "chrome"), undefined);
  assert.equal(stepBrowsers([], "chrome"), undefined);
  assert.equal(stepBrowsers(["firefox", "chrome"], "chrome"), undefined);
  assert.deepEqual(stepBrowsers(["chrome"], "chrome"), ["chrome"]);
});

test("stepBrowsers: refuses a list without the run's browser, or with one twice", () => {
  assert.deepEqual(stepBrowsers(["firefox"], "chrome"), {
    error:
      "browsers must include chrome, the browser this run is in: the step is tried here before it is written",
  });
  assert.deepEqual(stepBrowsers(["chrome", "chrome"], "chrome"), {
    error: "browsers lists a browser twice",
  });
});

test("limitedTo: limits inserted and replaced steps, leaves removals alone", () => {
  const goto = { kind: "goto", url: "/" } as const;
  assert.deepEqual(
    limitedTo(
      [
        { op: "insert", index: 0, step: goto },
        { op: "replace", index: 1, step: goto },
        { op: "remove", index: 2 },
      ],
      ["chrome"],
    ),
    [
      { op: "insert", index: 0, step: { ...goto, browsers: ["chrome"] } },
      { op: "replace", index: 1, step: { ...goto, browsers: ["chrome"] } },
      { op: "remove", index: 2 },
    ],
  );
});

test("a step written for some browsers stands alone: typing before and after it is not merged into it", () => {
  const file = path.join(
    mkdtempSync(path.join(os.tmpdir(), "step-browsers-")),
    "a.spec.ts",
  );
  const steps = new StepRecorder({ file, create: "t" });
  const locator: LocatorSpec = {
    chain: [{ method: "getByTestId", testId: "q" }],
    fallbacks: [],
  };
  const typed = (value: string) => ({
    type: "input" as const,
    key: "q",
    locator,
    value,
  });
  steps.observe(typed("a"));
  steps.observe(typed("ab"), ["firefox"]);
  steps.observe(typed("abc"));
  const source = readFileSync(file, "utf8");
  assert.deepEqual(
    parseSpec(source)[0]!.steps.map(({ step }) => step),
    [
      { kind: "fill", locator, value: { kind: "literal", value: "a" } },
      {
        kind: "fill",
        locator,
        value: { kind: "literal", value: "ab" },
        browsers: ["firefox"],
      },
      { kind: "fill", locator, value: { kind: "literal", value: "abc" } },
    ],
  );
  assert.match(source, /async \(\{ page, browserName \}\)/);
});
