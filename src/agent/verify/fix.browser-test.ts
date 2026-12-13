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
import { refIn, type ScriptedTurn } from "../../testing/scripted-model.js";

const fx = agentRunFixture(9634);

/** A project with one test, whose second step looks for an element that is not there any more */
function project() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-fix-"));
  mkdirSync(path.join(dir, "tests"));
  const file = path.join(dir, "tests/shop.spec.ts");
  const source = `import { test, expect } from "@revektory/samurai-framework";

test("shop", async ({ page }) => {
  await page.goto("${fx.appOrigin()}/");
  await page.getByTestId("old-email").fill("ann@example.com");
  await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
});
`;
  writeFileSync(file, source);
  return { dir, file, source, now: () => readFileSync(file, "utf8") };
}

/** A `samurai run` that passes or fails, call by call, and keeps the spec each call ran */
function outcomes(now: () => string, ...list: ("passed" | "failed")[]) {
  const ran: string[] = [];
  const run: RunSamurai = async (args) => {
    const outcome = list[Math.min(ran.length, list.length - 1)]!;
    ran.push(now());
    const file = args[args.indexOf("--file") + 1]!;
    const result =
      outcome === "passed"
        ? { status: "success", duration: 1 }
        : {
            status: "failed",
            type: "error",
            message: "no such field",
            stack: `Error\n    at ${file}:5:3`,
          };
    const lines = [
      { type: "test-end", name: "shop", file, browser: "firefox", result },
      {
        type: "run-end",
        summary: { status: result.status, duration: 1 },
      },
    ];
    return {
      code: outcome === "passed" ? 0 : 1,
      stdout: lines.map((line) => JSON.stringify(line)).join("\n"),
      stderr: "",
    };
  };
  return { run, ran };
}

const snapshot: ScriptedTurn = { calls: [{ name: "snapshot" }] };
const fills =
  (value: string): ScriptedTurn =>
  (last) => ({
    calls: [
      {
        name: "act",
        args: {
          kind: "fill",
          target: refIn(last, /\[(e\d+)\] textbox "Email"/),
          value,
        },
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
const finish = (args: object = {}): ScriptedTurn => ({
  calls: [{ name: "finish", args: { summary: "done", ...args } }],
});

const start = (
  turns: ScriptedTurn[],
  dir: string,
  run: RunSamurai,
  continueAt = 1,
) =>
  fx.start(
    turns,
    {
      projectDir: dir,
      file: "tests/shop.spec.ts",
      test: "shop",
      continueAt,
      fix: { error: "old-email matched 0 elements" },
    },
    undefined,
    undefined,
    run,
  );

test(
  "a step that is there already is written again in its place",
  OPTIONS,
  async () => {
    const p = project();
    const fake = outcomes(p.now, "passed");
    const { session, model } = start(
      [snapshot, fills("ann@example.com"), finish()],
      p.dir,
      fake.run,
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status: "passed", repairs: 0 });
    assert.equal(fake.ran.length, 1);
    assert.equal(result.steps, 3);
    assert.equal(p.now(), fake.ran[0]);
    assert.doesNotMatch(p.now(), /old-email/);
    assert.match(
      p.now(),
      /goto\([^\n]*\n[^\n]*fill\("ann@example.com"\)[^\n]*\n[^\n]*toBeVisible\(\)/,
    );
    assert.match(promptsText(model), /old-email matched 0 elements/);
  },
);

test("after two tries that fail the test is as it was", OPTIONS, async () => {
  const p = project();
  const fake = outcomes(p.now, "failed");
  const { session } = start(
    [
      snapshot,
      fills("one@example.com"),
      finish(),
      { calls: [{ name: "rewind", args: { step: 2 } }] },
      snapshot,
      fills("two@example.com"),
      finish(),
    ],
    p.dir,
    fake.run,
  );
  const result = await session.result;
  ended(result, "finished");
  assert.equal(result.verdict?.status, "failed");
  assert.equal(fake.ran.length, 2);
  assert.match(fake.ran[1]!, /two@example/);
  assert.equal(p.now(), p.source);
});

test(
  "a step the page cannot do any more is left alone, and the test is not run",
  OPTIONS,
  async () => {
    const p = project();
    const fake = outcomes(p.now, "passed");
    const { session } = start(
      // writing nothing is not an end
      [finish(), finish({ wrong: "app" })],
      p.dir,
      fake.run,
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status: "app", repairs: 0, step: 2 });
    assert.equal(fake.ran.length, 0);
    assert.equal(p.now(), p.source);
  },
);

test("a run that is stopped leaves the test as it was", OPTIONS, async () => {
  const p = project();
  const fake = outcomes(p.now, "passed");
  const run = start(
    [
      snapshot,
      fills("ann@example.com"),
      () => {
        run.session.stop();
        return snapshot;
      },
    ],
    p.dir,
    fake.run,
  );
  ended(await run.session.result, "stopped");
  assert.equal(p.now(), p.source);
});

test("a check is written again as the page is now", OPTIONS, async () => {
  const p = project();
  writeFileSync(
    p.file,
    p.source
      .replace('getByTestId("old-email")', 'getByLabel("Email")')
      .replace('name: "Shop"', 'name: "Store"'),
  );
  const fake = outcomes(p.now, "passed");
  const { session, model } = start(
    [snapshot, seesShop, finish()],
    p.dir,
    fake.run,
    2,
  );
  const result = await session.result;
  ended(result, "finished");
  assert.equal(result.verdict?.status, "passed");
  assert.doesNotMatch(p.now(), /Store/);
  assert.match(
    p.now(),
    /await expect\(page\.getByRole\("heading", \{ name: "Shop" \}\).*\)\.toBeVisible\(\);/,
  );
  assert.match(promptsText(model), /The step is a check/);
});
