import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AgentOptions } from "../types.js";
import type { RunSamurai } from "../../runner/samurai-process.js";
import {
  agentRunFixture,
  ended,
  OPTIONS,
  promptsText,
} from "../../testing/agent-run.js";
import { refIn, type ScriptedTurn } from "../../testing/scripted-model.js";

const { start } = agentRunFixture(9618);

/** A `samurai run` that answers each call with the next outcome: "passed", or the line of the spec it fails on */
function outcomes(...list: ("passed" | { line: number } | "broken")[]) {
  const calls: { args: string[]; env?: Record<string, string> }[] = [];
  const run: RunSamurai = async (args, { cwd, env, onLine }) => {
    const outcome = list[Math.min(calls.length, list.length - 1)]!;
    calls.push({ args, ...(env && { env }) });
    if (outcome === "broken")
      return { code: 2, stdout: "", stderr: "Unknown environment\n" };
    const file = args[args.indexOf("--file") + 1]!;
    onLine?.(JSON.stringify({ type: "test-line", file, line: 4 }));
    onLine?.("a spec's own output");
    const failed = outcome !== "passed";
    const lines = [
      {
        type: "test-end",
        name: "fills the form",
        file,
        browser: "firefox",
        result: failed
          ? {
              status: "failed",
              type: "error",
              message: "no such button",
              stack: `Error\n    at ${file}:${outcome.line}:3`,
            }
          : { status: "success", duration: 1 },
      },
      {
        type: "run-end",
        summary: { status: failed ? "failed" : "success", duration: 1 },
      },
    ];
    assert.ok(cwd);
    return {
      code: failed ? 1 : 0,
      stdout: lines.map((line) => JSON.stringify(line)).join("\n"),
      stderr: "",
    };
  };
  return { run, calls };
}

const finish = (args: object = {}): ScriptedTurn => ({
  calls: [{ name: "finish", args: { summary: "done", ...args } }],
});
const snapshot: ScriptedTurn = { calls: [{ name: "snapshot" }] };
const on =
  (kind: string, pattern: RegExp, value?: string): ScriptedTurn =>
  (last) => ({
    calls: [
      {
        name: "act",
        args: { kind, target: refIn(last, pattern), ...(value && { value }) },
      },
    ],
  });
const seesShop: ScriptedTurn = (last) => ({
  calls: [
    {
      name: "expect",
      args: {
        target: refIn(last, /\[(e\d+)\] heading "Shop"/),
        matcher: "toBeVisible",
      },
    },
  ],
});
const EMAIL = /\[(e\d+)\] textbox "Email"/;
const BUTTON = /\[(e\d+)\] button "Continue"/;

const run = (
  turns: ScriptedTurn[],
  fake: ReturnType<typeof outcomes>,
  verify: AgentOptions["verify"] = true,
) => start(turns, { verify }, undefined, undefined, fake.run);

test("a test that passes ends the run", OPTIONS, async () => {
  const fake = outcomes("passed");
  const { session, events } = run([finish()], fake);
  const result = await session.result;
  ended(result, "finished");
  assert.deepEqual(result.verdict, { status: "passed", repairs: 0 });
  assert.deepEqual(
    events.flatMap((e) => (e.type === "verify" ? [e.state] : [])),
    ["running", "running", "passed"],
  );
  assert.deepEqual(
    events.find((e) => e.type === "verify" && e.step !== undefined),
    { type: "verify", run: 1, of: 3, state: "running", step: 1 },
  );
  const [{ args, env }] = fake.calls as [(typeof fake.calls)[0]];
  assert.ok(args.includes("--headless"));
  assert.equal(args[args.indexOf("--port") + 1], "9619");
  assert.match(env!.SAMURAI_DATA_DIR!, /verify$/);
});

test(
  "a failure goes back to the agent, which rewinds and repairs it",
  OPTIONS,
  async () => {
    // the spec: 1 import, 3 test, 4 goto, 5 fill
    const fake = outcomes({ line: 5 }, "passed");
    const { session, model, steps, events } = run(
      [
        snapshot,
        on("fill", EMAIL, "wrong@example.com"),
        finish(),
        { calls: [{ name: "rewind", args: { step: 2 } }] },
        on("fill", EMAIL, "ann@example.com"),
        finish(),
      ],
      fake,
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status: "passed", repairs: 1 });
    const failed = events.find(
      (e) => e.type === "verify" && e.state === "failed",
    );
    assert.deepEqual(failed, {
      type: "verify",
      run: 1,
      of: 3,
      state: "failed",
      error: "no such button",
      step: 2,
    });
    assert.match(promptsText(model), /failed at step 2 .*no such button/);
    assert.match(
      promptsText(model),
      /Took the steps from 2 on out of the test and played the 1 before it/,
    );
    assert.deepEqual(
      steps().map((step) => step.kind),
      ["goto", "fill"],
    );
    assert.match(JSON.stringify(steps()), /ann@example/);
  },
);

test(
  "a check that was in the failing test may not go: the run does not finish without it",
  OPTIONS,
  async () => {
    const fake = outcomes({ line: 5 }, "passed");
    const { session, model } = run(
      [
        snapshot,
        seesShop,
        finish(),
        { calls: [{ name: "undo" }] },
        finish(),
        finish({ wrong: "app" }),
        snapshot,
        seesShop,
        finish({ wrong: "app" }),
      ],
      fake,
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, {
      status: "app",
      repairs: 0,
      error: "no such button",
      step: 2,
    });
    assert.match(promptsText(model), /no longer has this check: .*toBeVisible/);
    assert.equal(fake.calls.length, 1);
  },
);

test(
  "it ends after the last repair, and a test that cannot run is not a failure",
  OPTIONS,
  async () => {
    const fake = outcomes({ line: 4 });
    const { session } = run([finish()], fake, { repairs: 1 });
    const result = await session.result;
    ended(result, "finished");
    assert.equal(fake.calls.length, 2);
    assert.equal(result.verdict?.status, "failed");
    assert.equal(result.verdict?.repairs, 1);

    const broken = run([finish()], outcomes("broken"));
    assert.deepEqual((await broken.session.result).verdict, {
      status: "not-run",
      repairs: 0,
      error: "Unknown environment",
    });
  },
);

test(
  "a run that ends in the middle of a repair leaves the test as it was run",
  OPTIONS,
  async () => {
    const fake = outcomes({ line: 5 });
    const { session, file, steps } = start(
      [
        snapshot,
        on("click", BUTTON),
        finish(),
        { calls: [{ name: "rewind", args: { step: 2 } }] },
        snapshot,
      ],
      { verify: true, limits: { maxSteps: 6 } },
      undefined,
      undefined,
      fake.run,
    );
    const result = await session.result;
    ended(result, "step-limit");
    assert.equal(result.verdict?.status, "failed");
    assert.equal(result.steps, 2);
    assert.deepEqual(
      steps().map((step) => step.kind),
      ["goto", "click"],
      readFileSync(file, "utf8"),
    );
  },
);

test("a run that has to ask runs the test only on a yes", OPTIONS, async () => {
  for (const [answer, status, runs] of [
    ["run", "passed", 1],
    ["not now", "not-run", 0],
  ] as const) {
    const fake = outcomes("passed");
    const { session, events } = start(
      [finish()],
      { verify: { ask: true } },
      (event, current) => {
        if (event.type === "question") current().answer(event.id, answer);
      },
      undefined,
      fake.run,
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status, repairs: 0 });
    assert.equal(fake.calls.length, runs);
    const question = events.find((e) => e.type === "question");
    assert.equal(question?.type === "question" && question.verify, true);
  }
});

test(
  "without verify the test is not run and there is no verdict",
  OPTIONS,
  async () => {
    const fake = outcomes("passed");
    const { session } = run([finish()], fake, false);
    const result = await session.result;
    assert.equal(result.verdict, undefined);
    assert.equal(fake.calls.length, 0);
  },
);
