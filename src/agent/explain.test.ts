import assert from "node:assert/strict";
import { test } from "node:test";
import { scriptedModel } from "../testing/scripted-model.js";
import { explainFailure, failureText, type FailedTest } from "./explain.js";

const FAILED: FailedTest = {
  name: "pays",
  browser: "chrome",
  environment: "staging",
  error: "getByTestId('pay-btn') matched 0 elements",
  steps: [
    'await page.goto("/checkout");',
    'await page.getByTestId("pay-btn").click();',
  ],
  failedStep: 2,
  page: 'heading "Something went wrong"',
  console: ["POST /api/checkout 500"],
  history: ["passed", "passed"],
  run: { tests: 12, failed: [{ name: "refunds", error: "timed out" }] },
};

test("the model reads what is known, and nothing is said of what is not", () => {
  const text = failureText(FAILED);
  for (const part of [
    /## The test\npays\nBrowser: chrome\nEnvironment: staging/,
    /## The error, at step 2\ngetByTestId/,
    /1\. await page\.goto/,
    /## The page when it failed\nheading/,
    /## Errors the page logged\n- POST/,
    /## Earlier runs, newest first\npassed, passed/,
    /12 tests, of which 1 others failed\.\n- refunds: timed out/,
  ])
    assert.match(text, part);
  assert.equal(
    failureText({ name: "a", error: "boom" }),
    "## The test\na\n\n## The error\nboom",
  );
  const long = failureText({ name: "a", error: "b", page: "x".repeat(50_000) });
  assert.ok(long.length < 13_000);
});

const says = (answer: object) =>
  scriptedModel([{ text: JSON.stringify(answer) }]) as never;

test("an answer comes back with its evidence; a step that does not exist is left out", async () => {
  const result = await explainFailure({
    model: says({
      verdict: "app",
      text: " The checkout did not load. ",
      evidence: [
        { source: "step", step: 2, text: "Waited for the button" },
        { source: "step", step: 9, text: "made up" },
        { source: "console", step: null, text: "POST answered 500" },
      ],
    }),
    test: FAILED,
  });
  assert.ok(result.ok);
  assert.deepEqual(result.explanation, {
    verdict: "app",
    text: "The checkout did not load.",
    evidence: [
      { source: "step", step: 2, text: "Waited for the button" },
      { source: "console", text: "POST answered 500" },
    ],
  });
  assert.equal(result.tokens, 15);
  assert.equal(result.inputTokens, 10);
  assert.equal(result.outputTokens, 5);
  assert.equal(result.cachedInputTokens, undefined);
});

test("an answer that is not one, and a stopped one, do not pass for an explanation", async () => {
  const result = await explainFailure({
    model: scriptedModel([{ text: "It broke." }]) as never,
    test: FAILED,
  });
  assert.equal(result.ok, false);
  await assert.rejects(
    explainFailure({
      model: scriptedModel([{ hang: true }]) as never,
      test: FAILED,
      signal: AbortSignal.timeout(30),
    }),
  );
});
