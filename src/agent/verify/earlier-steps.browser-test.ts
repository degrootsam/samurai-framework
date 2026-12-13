import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { RunSamurai } from "../../runner/samurai-process.js";
import {
  agentRunFixture,
  ended,
  OPTIONS,
  promptsText,
} from "../../testing/agent-run.js";
import type { ScriptedTurn } from "../../testing/scripted-model.js";

const fx = agentRunFixture(9652);

function project() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-earlier-"));
  mkdirSync(path.join(dir, "tests"));
  const file = path.join(dir, "tests/shop.spec.ts");
  const o = fx.appOrigin();
  writeFileSync(
    file,
    `import { test } from "@revektory/samurai-framework";

test("shop", async ({ page }) => {
  await page.goto("${o}/");
  await page.goto("${o}/?old=1");
  await page.goto("${o}/?three=1");
});
`,
  );
  return { dir, now: () => readFileSync(file, "utf8") };
}

/** A `samurai run` that passes or fails every time */
const runs =
  (passes: boolean): RunSamurai =>
  async (args) => {
    const file = args[args.indexOf("--file") + 1]!;
    const result = passes
      ? { status: "success", duration: 1 }
      : {
          status: "failed",
          type: "error",
          message: "no",
          stack: `E\n    at ${file}:5:3`,
        };
    return {
      code: passes ? 0 : 1,
      stdout: [
        { type: "test-end", name: "shop", file, browser: "firefox", result },
        { type: "run-end", summary: { status: result.status, duration: 1 } },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
      stderr: "",
    };
  };

const call = (name: string, args: object = {}): ScriptedTurn => ({
  calls: [{ name, args }],
});

function goBackAndReplace(passes: boolean, finishes: number) {
  const p = project();
  const { session, model } = fx.start(
    [
      call("goBack", { step: 2 }),
      call("navigate", { url: "/?new=1" }),
      call("removeStep", { step: 3 }),
      ...Array.from({ length: finishes }, () =>
        call("finish", { summary: "done" }),
      ),
    ],
    {
      projectDir: p.dir,
      file: "tests/shop.spec.ts",
      test: "shop",
      continueAt: 3,
      verify: true,
      earlierSteps: true,
    },
    undefined,
    undefined,
    runs(passes),
  );
  return { ...p, model, result: session.result };
}

const order = (source: string) =>
  [...source.matchAll(/\?(\w+)=1/g)].map((m) => m[1]);

test(
  "the agent goes back, writes before an earlier step and takes one of the person's out",
  OPTIONS,
  async () => {
    const f = goBackAndReplace(true, 1);
    const result = await f.result;
    ended(result, "finished");
    assert.equal(result.verdict?.status, "passed");
    assert.deepEqual(order(f.now()), ["new", "three"]);
    assert.match(promptsText(f.model), /goBack/);
  },
);

test(
  "a step of the person's the agent took out comes back when the test does not pass",
  OPTIONS,
  async () => {
    const f = goBackAndReplace(false, 3);
    const result = await f.result;
    ended(result, "finished");
    assert.equal(result.verdict?.status, "failed");
    assert.deepEqual(order(f.now()), ["new", "old", "three"]);
  },
);

test("without earlierSteps the agent has no goBack", OPTIONS, async () => {
  const p = project();
  const { session } = fx.start(
    [call("goBack", { step: 2 }), call("finish", { summary: "done" })],
    {
      projectDir: p.dir,
      file: "tests/shop.spec.ts",
      test: "shop",
      continueAt: 3,
      verify: true,
    },
    undefined,
    undefined,
    runs(true),
  );
  const result = await session.result;
  ended(result, "finished");
  assert.deepEqual(order(p.now()), ["old", "three"]);
});
