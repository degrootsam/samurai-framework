import assert from "node:assert/strict";
import { test } from "node:test";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { scriptedModel } from "../testing/scripted-model.js";
import { checkVision } from "./vision-check.js";

/** A model whose provider answers every call with this error */
const failing = (error: unknown) =>
  new MockLanguageModelV4({
    doGenerate: async () => {
      throw error;
    },
  }) as never;

const apiError = (statusCode: number, responseBody = "{}") =>
  new APICallError({
    message: `status ${statusCode}`,
    url: "https://api.example/v1",
    requestBodyValues: {},
    statusCode,
    responseBody,
    isRetryable: false,
  });

test("a model that reads the word on the picture sees; the picture is all it is sent", async () => {
  const model = scriptedModel([{ text: "Maple" }]);
  assert.deepEqual(await checkVision({ model: model as never }), {
    result: "sees",
  });
  const [call] = model.doGenerateCalls;
  const content = JSON.stringify(call!.prompt);
  assert.match(content, /image\/png/);
  assert.match(content, /Which word is written in this picture/);
});

test("a wrong word, or a provider that refuses the picture, is blind", async () => {
  assert.deepEqual(
    await checkVision({
      model: scriptedModel([{ text: "I cannot see images." }]) as never,
    }),
    { result: "blind" },
  );
  for (const status of [400, 415, 422])
    assert.equal(
      (await checkVision({ model: failing(apiError(status)) })).result,
      "blind",
      String(status),
    );
});

test("a check that cannot run is unreachable: offline, a bad key, a limit, a gateway that says no", async () => {
  for (const error of [
    new TypeError("fetch failed"),
    apiError(401),
    apiError(429),
    apiError(503),
  ])
    assert.equal(
      (await checkVision({ model: failing(error) })).result,
      "unreachable",
    );
  const gateway = await checkVision({
    model: failing(apiError(400, JSON.stringify({ code: "limit_reached" }))),
  });
  assert.equal(gateway.result, "unreachable");
  assert.deepEqual("refusal" in gateway && gateway.refusal, {
    status: 400,
    code: "limit_reached",
  });
});
