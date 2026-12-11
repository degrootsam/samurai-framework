import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { RunSamurai } from "../runner/samurai-process.js";
import { agentRunFixture, ended, OPTIONS } from "../testing/agent-run.js";
import { refIn, type ScriptedTurn } from "../testing/scripted-model.js";

const fx = agentRunFixture(9640);
const API = JSON.stringify(path.resolve("src/api.ts"));

/** A project with one test that has code in it: `body` is its steps, and what it logs is in `lines` */
function project(body: string, around = "") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "agent-code-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  mkdirSync(path.join(dir, "tests"));
  const log = path.join(dir, "log");
  writeFileSync(log, "");
  writeFileSync(
    path.join(dir, "tests/helper.ts"),
    `import { appendFileSync } from "node:fs";
export const note = (line) => appendFileSync(${JSON.stringify(log)}, line + "\\n");
`,
  );
  const file = path.join(dir, "tests/shop.spec.ts");
  const source = `import { afterEach, beforeEach, expect, test } from ${API};
import { note } from "./helper.ts";
${around}
test("shop", async ({ page, secrets }) => {
${body}
});
`;
  writeFileSync(file, source);
  return {
    dir,
    source,
    now: () => readFileSync(file, "utf8"),
    files: () => readdirSync(path.join(dir, "tests")).sort(),
    lines: () => readFileSync(log, "utf8").split("\n").filter(Boolean),
  };
}

const start = (
  turns: ScriptedTurn[],
  dir: string,
  extra: Parameters<typeof fx.start>[1],
  run?: RunSamurai,
) =>
  fx.start(
    turns,
    { projectDir: dir, file: "tests/shop.spec.ts", test: "shop", ...extra },
    undefined,
    undefined,
    run,
  );

const done: ScriptedTurn = {
  calls: [{ name: "finish", args: { summary: "ok" } }],
};
const snapshot: ScriptedTurn = { calls: [{ name: "snapshot" }] };
/** Notes nothing: fills the field in, whatever is in it already */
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

const code = () => `  await page.goto("${fx.appOrigin()}/");
  const names = ["ann", "bob"];
  for (const name of names) await page.getByLabel("Email").fill(name);
  note("at " + (await page.getByLabel("Email").inputValue()));
  await page.getByRole("button", { name: "Continue" }).click();
  note("never");`;

test(
  "code before the agent's steps runs for real, and what comes after does not",
  OPTIONS,
  async () => {
    const p = project(
      code(),
      `beforeEach(() => note("before"));
afterEach(async ({ page }) => note("after at " + (await page.title())));`,
    );
    const during: string[] = [];
    const run = start(
      [
        snapshot,
        (last) => {
          during.push(...p.lines(), last);
          return done as { calls: [] };
        },
      ],
      p.dir,
      { continueAt: 4 },
    );
    ended(await run.session.result, "finished");
    // the agent has the page as the code left it, and the test has not ended yet
    assert.deepEqual(during.slice(0, 2), ["before", "at bob"]);
    assert.match(during[2]!, /textbox "Email".*bob/);
    assert.deepEqual(p.lines(), ["before", "at bob", "after at Shop"]);
    const played = run.events.flatMap((e) =>
      e.type === "replay" ? [e.n] : [],
    );
    assert.equal(played[0], 1);
    assert.ok(played.every((n) => n <= 4));
    assert.equal(p.now(), p.source);
    assert.deepEqual(p.files(), ["helper.ts", "shop.spec.ts"]);
  },
);

test(
  "code that fails ends the run before the agent starts, naming its step",
  OPTIONS,
  async () => {
    const p = project(`  await page.goto("${fx.appOrigin()}/");
  if (secrets) throw new Error("no such thing");
  await page.getByLabel("Email").fill("ann");`);
    const run = start([{ text: "never called" }], p.dir, { continueAt: 3 });
    const result = await run.session.result;
    ended(result, "error");
    assert.match(result.error!, /^step 2 \(.*failed: no such thing/);
    assert.equal(result.failedIn, "replay");
    assert.equal(result.replayStep, 2);
    assert.equal(run.model.doGenerateCalls.length, 0);
    assert.equal(p.now(), p.source);
    assert.deepEqual(p.files(), ["helper.ts", "shop.spec.ts"]);
  },
);

test(
  "code that takes longer than a test may is given up",
  OPTIONS,
  async () => {
    const p = project(`  await page.goto("${fx.appOrigin()}/");
  await new Promise(() => {});
  await page.getByLabel("Email").fill("ann");`);
    const run = start([{ text: "never called" }], p.dir, {
      continueAt: 2,
      timeout: 3000,
    });
    const result = await run.session.result;
    ended(result, "error");
    assert.match(result.error!, /timed out after 3 s/);
  },
);

test(
  "the agent repairs a step after code, and a rewind runs the test again from its start",
  OPTIONS,
  async () => {
    const p = project(`  await page.goto("${fx.appOrigin()}/");
  note(String(await page.evaluate("localStorage.length")));
  await page.evaluate("localStorage.setItem('seen', '1'), null");
  await page.getByTestId("gone").click();
  await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();`);
    let calls = 0;
    const run: RunSamurai = async (args) => {
      const file = args[args.indexOf("--file") + 1]!;
      const failed = calls++ === 0;
      const result = failed
        ? {
            status: "failed",
            type: "error",
            message: "no",
            stack: `E\n    at ${file}:8:3`,
          }
        : { status: "success", duration: 1 };
      return {
        code: failed ? 1 : 0,
        stdout: [
          { type: "test-end", name: "shop", file, browser: "firefox", result },
          { type: "run-end", summary: { status: result.status, duration: 1 } },
        ]
          .map((line) => JSON.stringify(line))
          .join("\n"),
        stderr: "",
      };
    };
    const { session } = start(
      [
        snapshot,
        fills("one@example.com"),
        done,
        { calls: [{ name: "rewind", args: { step: 4 } }] },
        snapshot,
        fills("two@example.com"),
        done,
      ],
      p.dir,
      { continueAt: 3, fix: true },
      run,
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(result.verdict, { status: "passed", repairs: 1 });
    // a new visitor each time
    assert.deepEqual(p.lines(), ["0", "0"]);
    assert.match(p.now(), /fill\("two@example.com"\)/);
    assert.doesNotMatch(p.now(), /one@example|gone/);
    assert.deepEqual(p.files(), ["helper.ts", "shop.spec.ts"]);
  },
);
