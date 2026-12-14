import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type Page from "../browser/page.js";
import {
  agentRunFixture,
  ended,
  OPTIONS,
  pause,
} from "../testing/agent-run.js";
import type { AgentEvent, AgentSession } from "./types.js";

const fx = agentRunFixture(9660);
const { start } = fx;

/** The middle of an element, in CSS pixels of the viewport (the frames' coordinates) */
async function centre(page: Page, selector: string) {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function click(session: AgentSession, at: { x: number; y: number }) {
  await session.input({ type: "pointer", action: "move", ...at });
  await session.input({ type: "pointer", action: "down", ...at });
  await session.input({ type: "pointer", action: "up", ...at });
}

const turns = [
  { calls: [{ name: "snapshot" }] },
  { calls: [{ name: "snapshot" }] },
  { calls: [{ name: "finish", args: { summary: "ok" } }] },
];

/** Runs the agent on /drive and lets `drive` play the person once the agent stopped for them */
async function whileDriving(
  drive: (session: AgentSession, page: Page) => Promise<void>,
) {
  let page!: Page;
  let handed = false;
  let failure: unknown;
  const run = start(
    turns,
    { url: `${fx.appOrigin()}/drive`, liveView: true },
    (event, session) => {
      if (event.type !== "usage" || handed) return;
      handed = true;
      const s = session();
      s.takeOver();
      void (async () => {
        await pause(1200); // the person's recorder is on
        await drive(s, page).catch((error: unknown) => (failure = error));
        await pause(900);
        s.handBack();
      })();
    },
    (p) => (page = p),
  );
  ended(await run.session.result, "finished");
  if (failure) throw failure;
  return run;
}

test(
  "the person's clicks, keys and pasted text reach the headless page and are recorded",
  OPTIONS,
  async () => {
    let value = "";
    const run = await whileDriving(async (session, page) => {
      await click(session, await centre(page, "#email"));
      for (const key of ["a", "b"]) {
        await session.input({ type: "key", action: "down", key });
        await session.input({ type: "key", action: "up", key });
      }
      await session.input({ type: "text", text: "@example.com" });
      await pause(300);
      value = (await page.locator("#email").inputValue()) ?? "";
    });
    assert.equal(value, "ab@example.com");
    const fills = run.steps().filter((s) => s.kind === "fill");
    assert.equal(fills.length, 1, JSON.stringify(run.steps()));
  },
);

test(
  "input is ignored unless the person took over (here the run is only paused)",
  OPTIONS,
  async () => {
    let page!: Page;
    let value: string | null = "unread";
    const run = start(
      turns,
      { url: `${fx.appOrigin()}/drive` },
      (event, session) => {
        if (event.type !== "usage" || value !== "unread") return;
        value = null;
        const s = session();
        s.pause();
        void (async () => {
          await click(s, await centre(page, "#email"));
          await s.input({ type: "text", text: "not mine" });
          value = await page.locator("#email").inputValue();
        })().finally(() => s.resume());
      },
      (p) => (page = p),
    );
    ended(await run.session.result, "finished");
    assert.equal(value, "");
    assert.ok(!run.steps().some((s) => s.kind === "fill"));
  },
);

test(
  "a file chooser is told as an event and answered with chooseFiles",
  OPTIONS,
  async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "person-file-"));
    const file = path.join(dir, "photo.txt");
    writeFileSync(file, "hello");
    let chosen = "";
    const run = await whileDriving(async (session, page) => {
      await click(session, await centre(page, "#file"));
      await pause(800);
      await session.chooseFiles([file]);
      await pause(300);
      chosen = await page.evaluate<string>(
        `document.getElementById("file").files[0]?.name ?? ""`,
      );
    });
    const asked = run.events.filter(
      (e): e is Extract<AgentEvent, { type: "file-chooser" }> =>
        e.type === "file-chooser",
    );
    assert.equal(asked.length, 1);
    assert.equal(asked[0]!.multiple, false);
    assert.equal(chosen, "photo.txt");
  },
);

test(
  "the live view and the input follow a tab the person opens, and go back to the agent's page on hand back",
  OPTIONS,
  async () => {
    let typed = "";
    const run = await whileDriving(async (session, page) => {
      await click(session, await centre(page, "#tab"));
      await pause(1500);
      // The input goes to the new tab now, not to the agent's page
      await session.input({ type: "text", text: "x" });
      typed = (await page.locator("#email").inputValue()) ?? "";
    });
    assert.equal(
      typed,
      "",
      "the text went to the new tab, not the agent's page",
    );
    const urls = run.events.flatMap((e) => (e.type === "url" ? [e.url] : []));
    assert.ok(
      urls.some((u) => u.endsWith("/next")),
      `the stream showed the new tab: ${urls.join(", ")}`,
    );
    assert.ok(
      urls[urls.length - 1]!.endsWith("/drive"),
      `the stream went back to the agent's page on hand back: ${urls.join(", ")}`,
    );
  },
);
