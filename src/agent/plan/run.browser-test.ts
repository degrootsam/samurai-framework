import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import {
  ended,
  endedOnce,
  kinds,
  OPTIONS,
  promptsText,
} from "../../testing/agent-run.js";
import {
  refIn,
  scriptedModel,
  type ScriptedTurn,
} from "../../testing/scripted-model.js";
import { browserConfig } from "../../testing/test-browser.js";
import { runAgent, runPlan } from "../index.js";
import type { AgentEvent } from "../types.js";
import { parsePlan } from "./plan-file.js";

const FORM = `<!doctype html><title>Contact</title><h1>Contact</h1>
<form method="post" action="/submit"><label for="n">Name</label><input id="n" name="n">
<button type="submit">Send</button></form>`;

let app: Server;
let origin = "";
let hits: string[] = [];

before(async () => {
  app = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.url !== "/favicon.ico") hits.push(`${req.method} ${req.url}`);
      res.setHeader("content-type", "text/html");
      res.end(req.method === "POST" ? "<h1>Thanks</h1>" : FORM);
    });
  });
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(app.address() as { port: number }).port}`;
});

after(() => app?.close());

const common = (dir: string) => ({
  projectDir: dir,
  config: browserConfig(),
  dataDir: path.join(dir, "data"),
  url: `${origin}/`,
  headless: true,
  port: 9613,
});

const sendPlan = (told: string[]) =>
  [
    { calls: [{ name: "snapshot" }] },
    (last: string) => ({
      calls: [
        {
          name: "act",
          args: {
            kind: "fill",
            target: refIn(last, /\[(e\d+)\] textbox "Name"/),
            value: "Sam",
          },
        },
      ],
    }),
    {
      calls: [
        {
          name: "step",
          args: {
            text: 'Fill "Name" (textbox) with `Sam`.',
            expect: "the field shows Sam",
          },
        },
      ],
    },
    { calls: [{ name: "snapshot" }] },
    (last: string) => ({
      calls: [
        {
          name: "act",
          args: {
            kind: "click",
            target: refIn(last, /\[(e\d+)\] button "Send"/),
          },
        },
      ],
    }),
    // the guard's notice comes with the click's answer or the next one, once
    (last: string) => (told.push(last), { calls: [{ name: "snapshot" }] }),
    (last: string) => (
      told.push(last),
      {
        calls: [
          {
            name: "notDone",
            args: { text: 'Click "Send" (button) was blocked: it submits.' },
          },
        ],
      }
    ),
    { calls: [{ name: "finish", args: { summary: "Planned the form" } }] },
  ] satisfies ScriptedTurn[];

async function planRun(forms: "send" | "decline" | "block") {
  hits = [];
  const dir = mkdtempSync(path.join(os.tmpdir(), "plan-run-"));
  const events: AgentEvent[] = [];
  const told: string[] = [];
  const holder: { session?: ReturnType<typeof runPlan> } = {};
  holder.session = runPlan({
    ...common(dir),
    model: scriptedModel(sendPlan(told)),
    goal: "Send a message",
    out: "plans/contact.md",
    ...(forms === "block" && { forms: "block" as const }),
    onEvent: (event) => {
      events.push(event);
      if (event.type === "question" && event.send)
        queueMicrotask(() => holder.session!.answer(event.id, forms));
    },
  });
  const result = await holder.session.result;
  const plan = parsePlan(
    readFileSync(path.join(dir, "plans/contact.md"), "utf8"),
  );
  return { result, events, told, plan };
}

test(
  "a plan run fills the form, asks before the submit, and a no sends nothing and lands under Open questions",
  OPTIONS,
  async () => {
    const { result, events, told, plan } = await planRun("decline");
    ended(result as never, "finished");
    assert.equal(result.summary, "Planned the form");
    assert.equal(result.steps, 1);
    endedOnce(events);
    assert.ok(kinds(events).includes("plan-step"));
    assert.equal(kinds(events).includes("step"), false, "no spec step");
    const asked = events.filter((e) => e.type === "question");
    assert.equal(asked.length, 1);
    const outcome = events.find(
      (e) => e.type === "plan" && /not sent: the person declined/.test(e.text),
    );
    assert.ok(outcome, "no activity line about the decline");
    assert.deepEqual(hits, ["GET /"], "the server never saw the POST");
    assert.equal(plan.goal, "Send a message");
    assert.equal(plan.start, `${origin}/`);
    assert.deepEqual(plan.steps, [
      {
        text: 'Fill "Name" (textbox) with `Sam`.',
        expect: "the field shows Sam",
      },
    ]);
    assert.deepEqual(plan.notDone, [
      'Click "Send" (button) was blocked: it submits.',
    ]);
    assert.match(
      plan.questions.join("\n"),
      /after POST \/submit\? Not checked: the person did not allow it/,
    );
    assert.match(
      told.join("\n"),
      /not sent: the person did not allow it \(POST \/submit\)/,
    );
  },
);

test(
  "a plan run sends the form after a yes and tells the agent what came back",
  OPTIONS,
  async () => {
    const { result, events, told, plan } = await planRun("send");
    ended(result as never, "finished");
    assert.deepEqual(hits, ["GET /", "POST /submit"]);
    const sent = events.find(
      (e) =>
        e.type === "plan" && /POST \/submit sent after a yes: 200/.test(e.text),
    );
    assert.ok(sent, "no activity line about the send");
    assert.match(
      told.join("\n"),
      /sent: the person allowed POST \/submit, the app answered 200 "Thanks"/,
    );
    assert.deepEqual(plan.questions, []);
  },
);

test(
  "a plan run with forms block asks nobody and notes it under Open questions",
  OPTIONS,
  async () => {
    const { result, events, plan } = await planRun("block");
    ended(result as never, "finished");
    assert.equal(
      events.some((e) => e.type === "question"),
      false,
    );
    assert.deepEqual(hits, ["GET /"]);
    assert.match(plan.questions.join("\n"), /nobody could be asked/);
  },
);

test(
  "a plan run stopped at the step limit leaves a valid plan",
  OPTIONS,
  async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "plan-run-"));
    const events: AgentEvent[] = [];
    const session = runPlan({
      ...common(dir),
      model: scriptedModel([{ calls: [{ name: "snapshot" }] }]),
      goal: "Look around",
      out: "p.md",
      limits: { maxSteps: 2 },
      onEvent: (event) => events.push(event),
    });
    ended((await session.result) as never, "step-limit");
    endedOnce(events);
    assert.equal(
      parsePlan(readFileSync(path.join(dir, "p.md"), "utf8")).steps.length,
      0,
    );
  },
);

test(
  "generate with a plan puts the plan text in the first prompt",
  OPTIONS,
  async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "plan-run-"));
    const model = scriptedModel([
      { calls: [{ name: "finish", args: { summary: "ok" } }] },
    ]);
    const text = "# Plan: x\n\n## Steps\n\n1. Fill the PLAN-MARKER field.\n";
    const result = await runAgent({
      ...common(dir),
      model,
      goal: "Send a message",
      file: "tests/a.spec.ts",
      create: "sends",
      plan: text,
    }).result;
    ended(result, "finished");
    const prompts = promptsText(model);
    assert.match(prompts, /Plan (\\\\n)?\(written earlier/);
    assert.ok(prompts.includes("Fill the PLAN-MARKER field."));
    assert.match(prompts, /The goal comes with a plan/);
  },
);

/** The writing agent fills the form and clicks Send; `forms` is how the run handles what that sends */
async function writeRun(forms: "send" | "decline" | undefined) {
  hits = [];
  const dir = mkdtempSync(path.join(os.tmpdir(), "plan-run-"));
  const events: AgentEvent[] = [];
  const told: string[] = [];
  const model = scriptedModel([
    { calls: [{ name: "snapshot" }] },
    (last: string) => ({
      calls: [
        {
          name: "act",
          args: {
            kind: "click",
            target: refIn(last, /\[(e\d+)\] button "Send"/),
            reason: "To see the thank-you page",
          },
        },
      ],
    }),
    (last: string) => (told.push(last), { calls: [{ name: "snapshot" }] }),
    (last: string) => (
      told.push(last),
      { calls: [{ name: "finish", args: { summary: "Sent the form" } }] }
    ),
  ]);
  const holder: { session?: ReturnType<typeof runAgent> } = {};
  holder.session = runAgent({
    ...common(dir),
    model,
    goal: "Send a message",
    file: "tests/contact.spec.ts",
    create: "sends a message",
    ...(forms !== undefined && { forms: "ask" as const }),
    onEvent: (event) => {
      events.push(event);
      if (event.type === "question" && event.send && forms !== undefined)
        queueMicrotask(() => holder.session!.answer(event.id, forms));
    },
  });
  const result = await holder.session.result;
  return { result, events, told, prompts: promptsText(model) };
}

test(
  "the writing agent with forms ask holds the submit, and a no sends nothing and tells the agent",
  OPTIONS,
  async () => {
    const { result, events, told, prompts } = await writeRun("decline");
    ended(result, "finished");
    const asked = events.filter((e) => e.type === "question" && e.send);
    assert.equal(asked.length, 1);
    assert.match(
      JSON.stringify(asked[0]),
      // The button's name is best effort: Chrome sends before the click answers
      /"reason":"To see the thank-you page"/,
    );
    assert.deepEqual(hits, ["GET /"], "the server never saw the POST");
    assert.ok(
      events.some(
        (e) =>
          e.type === "plan" && /not sent: the person declined/.test(e.text),
      ),
    );
    assert.match(
      told.join("\n"),
      /not sent: the person did not allow it \(POST \/submit\); do not try it again/,
    );
    assert.match(prompts, /The person allows what is sent/);
  },
);

test(
  "the writing agent with forms ask sends after a yes; without it, it sends and asks nothing",
  OPTIONS,
  async () => {
    const yes = await writeRun("send");
    ended(yes.result, "finished");
    assert.deepEqual(hits, ["GET /", "POST /submit"]);
    assert.match(
      yes.told.join("\n"),
      /sent: the person allowed POST \/submit, the app answered 200 "Thanks"/,
    );
    const plain = await writeRun(undefined);
    ended(plain.result, "finished");
    assert.deepEqual(hits, ["GET /", "POST /submit"]);
    assert.equal(
      plain.events.some((e) => e.type === "question"),
      false,
    );
    assert.doesNotMatch(plain.prompts, /The person allows what is sent/);
  },
);
