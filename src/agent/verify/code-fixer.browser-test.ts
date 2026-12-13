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
import type { CodeSuggestion } from "../types.js";

const fx = agentRunFixture(9646);

const OLD = `for (const name of ["Remove"]) {
  await page.getByText(name).click();
}`;
const NEW = `const go = page.getByRole("button", { name: "Continue" });
await go.click();`;

function project() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-suggests-"));
  mkdirSync(path.join(dir, "tests"));
  const file = path.join(dir, "tests/shop.spec.ts");
  const source = `import { test, expect } from "@revektory/samurai-framework";

test("shop", async ({ page }) => {
  await page.goto("${fx.appOrigin()}/");
  ${OLD.replaceAll("\n", "\n  ")}
  await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
});
`;
  writeFileSync(file, source);
  return { dir, source, now: () => readFileSync(file, "utf8") };
}

const suggests = (code: string, why = "It is a button now."): ScriptedTurn => ({
  calls: [{ name: "suggestCode", args: { code, why } }],
});

/** Runs the agent on the code step; `answers` are the person's, `runs` how each run of the test ends */
function fix(
  turns: ScriptedTurn[],
  { answers = [] as string[], runs = ["passed"] as string[] },
) {
  const p = project();
  const asked: { suggestion: CodeSuggestion; file: string }[] = [];
  const ran: string[] = [];
  const run: RunSamurai = async (args) => {
    const outcome = runs[Math.min(ran.length, runs.length - 1)]!;
    ran.push(p.now());
    const file = args[args.indexOf("--file") + 1]!;
    const result =
      outcome === "passed"
        ? { status: "success", duration: 1 }
        : {
            status: "failed",
            type: "error",
            message: outcome,
            stack: `E\n    at ${file}:6:3`,
          };
    return {
      code: outcome === "passed" ? 0 : 1,
      stdout: [
        { type: "test-end", name: "shop", file, browser: "firefox", result },
        { type: "run-end", summary: { status: result.status, duration: 1 } },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n"),
      stderr: "",
    };
  };
  const { session, model } = fx.start(
    turns,
    {
      projectDir: p.dir,
      file: "tests/shop.spec.ts",
      test: "shop",
      continueAt: 1,
      fix: { error: "Remove is gone" },
    },
    (event, get) => {
      if (event.type !== "question" || !event.code) return;
      asked.push({ suggestion: event.code, file: p.now() });
      const answer = answers[asked.length - 1]!;
      if (answer === "stop") get().stop();
      else queueMicrotask(() => get().answer(event.id, answer));
    },
    undefined,
    run,
  );
  return { ...p, asked, ran, model, result: session.result };
}

test("code runs and is written only after a yes", OPTIONS, async () => {
  const f = fix([{ calls: [{ name: "snapshot" }] }, suggests(NEW)], {
    answers: ["run"],
  });
  const result = await f.result;
  ended(result, "finished");
  assert.deepEqual(result.verdict, { status: "passed", repairs: 0, step: 2 });
  assert.deepEqual(f.asked[0]!.suggestion, {
    step: 2,
    before: OLD,
    after: NEW,
    why: "It is a button now.",
  });
  // Not a trace of it while the person was asked
  assert.doesNotMatch(f.asked[0]!.file, /Continue/);
  assert.equal(f.ran.length, 1);
  assert.equal(f.now(), f.ran[0]);
  assert.equal(
    f.now(),
    f.source.replace(
      OLD.replaceAll("\n", "\n  "),
      NEW.replaceAll("\n", "\n  "),
    ),
  );
  // goto, the two new statements and the check
  assert.equal(result.steps, 4);
  assert.match(promptsText(f.model), /Remove is gone/);
});

test(
  "a no, whatever it says, ends it with the step as it was",
  OPTIONS,
  async () => {
    for (const answer of ["don't run", "yes", ""]) {
      const f = fix([suggests(NEW)], { answers: [answer] });
      const result = await f.result;
      ended(result, "finished");
      assert.equal(result.verdict?.status, "declined");
      assert.equal(f.ran.length, 0);
      assert.equal(f.now(), f.source);
    }
  },
);

test(
  "stopped while it asks: nothing ran, the step is as it was",
  OPTIONS,
  async () => {
    const f = fix([suggests(NEW)], { answers: ["stop"] });
    ended(await f.result, "stopped");
    assert.equal(f.ran.length, 0);
    assert.equal(f.now(), f.source);
  },
);

test(
  "the second try is asked too, with why the first failed; then it is over",
  OPTIONS,
  async () => {
    const f = fix(
      [suggests(NEW), suggests(`${NEW}\nawait page.reload();`, "And again.")],
      { answers: ["run", "run"], runs: ["a dialog covers it", "still not"] },
    );
    const result = await f.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, {
      status: "failed",
      repairs: 1,
      step: 2,
      error: "still not",
    });
    assert.equal(result.summary, "still not");
    assert.deepEqual(
      f.asked.map(({ suggestion: { before, error } }) => [before, error]),
      [
        [OLD, undefined],
        [OLD, "a dialog covers it"],
      ],
    );
    assert.doesNotMatch(f.asked[1]!.file, /Continue/);
    assert.equal(f.ran.length, 2);
    assert.equal(f.now(), f.source);
  },
);

test(
  "code that is refused is not shown, and the agent has no other way to change the test",
  OPTIONS,
  async () => {
    const f = fix(
      [
        suggests(`${NEW}\n});\ntest("more", async () => {`),
        { calls: [{ name: "act", args: { kind: "click", target: "e1" } }] },
        { calls: [{ name: "finish", args: { summary: "No.", wrong: "app" } }] },
      ],
      {},
    );
    const result = await f.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status: "app", repairs: 0, step: 2 });
    assert.deepEqual(f.asked, []);
    assert.equal(f.ran.length, 0);
    assert.equal(f.now(), f.source);
  },
);

test(
  "a step that is not part of the test is taken out, after a yes",
  OPTIONS,
  async () => {
    const why = "qwe is not code of the test: it only throws.";
    const f = fix([{ calls: [{ name: "removeStep", args: { why } }] }], {
      answers: ["run"],
    });
    const result = await f.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status: "passed", repairs: 0, step: 2 });
    assert.deepEqual(f.asked[0]!.suggestion, {
      step: 2,
      before: OLD,
      after: "",
      why,
    });
    assert.equal(
      f.now(),
      f.source.replace(`  ${OLD.replaceAll("\n", "\n  ")}\n`, ""),
    );
    // goto and the check
    assert.equal(result.steps, 2);
    assert.match(promptsText(f.model), /removeStep/);
  },
);
