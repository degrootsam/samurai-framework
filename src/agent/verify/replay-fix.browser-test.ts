import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { RunSamurai } from "../../runner/samurai-process.js";
import type { AgentEvent } from "../types.js";
import {
  agentRunFixture,
  ended,
  OPTIONS,
  promptsText,
} from "../../testing/agent-run.js";
import type { ScriptedTurn } from "../../testing/scripted-model.js";

const fx = agentRunFixture(9670);

/** A test whose step 2 clicks a button the page does not have, so the replay fails there */
function project() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-replay-fix-"));
  mkdirSync(path.join(dir, "tests"));
  const file = path.join(dir, "tests/shop.spec.ts");
  const o = fx.appOrigin();
  writeFileSync(
    file,
    `import { test } from "@revektory/samurai-framework";

test("shop", async ({ page }) => {
  await page.goto("${o}/");
  await page.getByRole("button", { name: "Gone for good" }).click();
  await page.goto("${o}/?three=1");
});
`,
  );
  return { dir, now: () => readFileSync(file, "utf8") };
}

/** A `samurai run` that passes */
const passes: RunSamurai = async (args) => {
  const file = args[args.indexOf("--file") + 1]!;
  const result = { status: "success", duration: 1 };
  return {
    code: 0,
    stdout: [
      { type: "test-end", name: "shop", file, browser: "firefox", result },
      { type: "run-end", summary: { status: "success", duration: 1 } },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n"),
    stderr: "",
  };
};

const call = (name: string, args: object = {}): ScriptedTurn => ({
  calls: [{ name, args }],
});

/** Continues after step 3; the replay fails at step 2. `turns` is what the agent does; `answer` the person's */
function continueTest(turns: ScriptedTurn[], answer = "change") {
  const p = project();
  const before = p.now();
  const events: AgentEvent[] = [];
  const { session, model } = fx.start(
    turns,
    {
      projectDir: p.dir,
      file: "tests/shop.spec.ts",
      test: "shop",
      continueAt: 3,
      verify: true,
      earlierSteps: true,
      timeout: 20000,
    },
    (event, get) => {
      events.push(event);
      if (event.type === "question" && event.change)
        queueMicrotask(() => get().answer(event.id, answer));
    },
    undefined,
    passes,
  );
  return { ...p, before, events, model, result: session.result };
}

const fix = [
  call("navigate", { url: "/?fixed=1" }),
  call("replaceStep", { step: 3, why: "The button is gone." }),
];

test(
  "a step that fails while replaying is fixed, and the agent continues where it was asked to",
  OPTIONS,
  async () => {
    const f = continueTest([
      ...fix,
      call("navigate", { url: "/?added=1" }),
      call("finish", { summary: "done" }),
    ]);
    const result = await f.result;
    ended(result, "finished");
    assert.deepEqual(
      [...f.now().matchAll(/\/\?(\w+)=1/g)].map((m) => m[1]),
      ["fixed", "three", "added"],
    );
    const fixing = f.events.find((e) => e.type === "replay-fix");
    assert.equal(fixing?.type === "replay-fix" && fixing.step, 2);
    assert.deepEqual(
      f.events.flatMap((e) => (e.type === "continue-at" ? [e.at] : [])),
      [1, 3],
    );
    assert.deepEqual(
      result.edits?.map(({ kind, index }) => [kind, index]),
      [["changed", 1]],
    );
    const text = promptsText(f.model);
    assert.match(text, /step 2 of the test failed while it was replayed/);
    assert.match(text, /replayed up to step 3/);
  },
);

test(
  "when the person keeps the failing step, the run ends with the replay error and the test as it was",
  OPTIONS,
  async () => {
    const f = continueTest(
      [...fix, call("finish", { summary: "never" })],
      "keep",
    );
    const result = await f.result;
    ended(result, "error");
    assert.equal(result.failedIn, "replay");
    assert.equal(result.replayStep, 2);
    assert.equal(result.replayFix, "kept");
    assert.match(result.error ?? "", /^step 2 \(/);
    assert.equal(f.now(), f.before);
  },
);

test(
  "when the agent cannot fix it, the run ends with the replay error and the test as it was",
  OPTIONS,
  async () => {
    const f = continueTest([
      call("navigate", { url: "/?tried=1" }),
      call("finish", { summary: "The button is gone." }),
    ]);
    const result = await f.result;
    ended(result, "error");
    assert.equal(result.replayFix, "failed");
    assert.equal(result.replayStep, 2);
    assert.equal(f.now(), f.before);
  },
);
