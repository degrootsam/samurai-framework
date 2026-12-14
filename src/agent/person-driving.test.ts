import { test } from "node:test";
import assert from "node:assert/strict";
import type { Browser } from "../browser/browser.js";
import type { FileChooser } from "../browser/file-chooser.js";
import type Page from "../browser/page.js";
import type { TabWatchHandlers } from "../browser/tab-watch.js";
import { PersonDriving, performInput } from "./person-driving.js";
import type { AgentEvent } from "./types.js";

/** A page that writes down the input it gets */
function fakePage(id = "ctx-1") {
  const calls: string[] = [];
  const listeners = new Set<(c: FileChooser) => void>();
  const page = {
    contextId: id,
    closed: false,
    mouse: {
      move: async (x: number, y: number) => void calls.push(`move ${x},${y}`),
      down: async (o: { button: string }) =>
        void calls.push(`down ${o.button}`),
      up: async (o: { button: string }) => void calls.push(`up ${o.button}`),
      wheel: async (dx: number, dy: number) =>
        void calls.push(`wheel ${dx},${dy}`),
    },
    keyboard: {
      down: async (key: string) => {
        if (key === "Dead")
          throw new Error('keyboard.down(): unknown key "Dead"');
        calls.push(`keydown ${key}`);
      },
      up: async (key: string) => void calls.push(`keyup ${key}`),
      insertText: async (text: string) => void calls.push(`text ${text}`),
    },
    on: (_e: string, fn: (c: FileChooser) => void) => listeners.add(fn),
    off: (_e: string, fn: (c: FileChooser) => void) => listeners.delete(fn),
  };
  return {
    page: page as unknown as Page,
    calls,
    open: (chooser: FileChooser) => listeners.forEach((fn) => fn(chooser)),
    listeners,
    close: () => (page.closed = true),
  };
}

function fakeBrowser() {
  const watch: { handlers?: TabWatchHandlers; stopped: boolean } = {
    stopped: false,
  };
  const browser = {
    watchTabs: async (handlers: TabWatchHandlers) => {
      watch.handlers = handlers;
      return async () => void (watch.stopped = true);
    },
  } as unknown as Browser;
  return { browser, watch };
}

function driving() {
  const base = fakePage();
  const { browser, watch } = fakeBrowser();
  const events: AgentEvent[] = [];
  const followed: Page[] = [];
  const person = new PersonDriving(base.page, browser, {
    emit: (e) => events.push(e),
    follow: (p) => followed.push(p),
  });
  return { base, person, watch, events, followed };
}

test("performInput: pointer, wheel, keys and text, in CSS pixels of the frame", async () => {
  const { page, calls } = fakePage();
  await performInput(page, { type: "pointer", action: "move", x: 10, y: 20 });
  await performInput(page, {
    type: "pointer",
    action: "down",
    x: 10,
    y: 20,
    button: "right",
  });
  await performInput(page, { type: "pointer", action: "up", x: 10, y: 20 });
  await performInput(page, {
    type: "wheel",
    x: 5,
    y: 6,
    deltaX: 0,
    deltaY: 120,
  });
  await performInput(page, { type: "key", action: "down", key: " " });
  await performInput(page, { type: "key", action: "up", key: "Enter" });
  await performInput(page, { type: "text", text: "pasted" });
  assert.deepEqual(calls, [
    "move 10,20",
    "move 10,20",
    "down right",
    "move 10,20",
    "up left",
    "move 5,6",
    "wheel 0,120",
    "keydown Space",
    "keyup Enter",
    "text pasted",
  ]);
});

test("performInput: a key the keyboard does not know is left out", async () => {
  const { page, calls } = fakePage();
  await performInput(page, { type: "key", action: "down", key: "Dead" });
  assert.deepEqual(calls, []);
});

test("input is ignored before begin and after end, and runs in order while driving", async () => {
  const { base, person } = driving();
  await person.input({ type: "text", text: "early" });
  await person.begin();
  void person.input({ type: "text", text: "a" });
  await person.input({ type: "text", text: "b" });
  await person.end();
  await person.input({ type: "text", text: "late" });
  assert.deepEqual(base.calls, ["text a", "text b"]);
});

test("a tab the page opens takes the input and the live view; closing it goes back", async () => {
  const { base, person, watch, followed } = driving();
  await person.begin();
  const tab = fakePage("ctx-2");
  watch.handlers!.opened(tab.page);
  await person.input({ type: "text", text: "in tab" });
  assert.deepEqual(tab.calls, ["text in tab"]);
  watch.handlers!.closed("ctx-2");
  await person.input({ type: "text", text: "back" });
  assert.deepEqual(base.calls, ["text back"]);
  assert.deepEqual(followed, [tab.page, base.page]);
  await person.end();
  assert.equal(watch.stopped, true);
});

test("end goes back to the agent's page and leaves the person's tab open", async () => {
  const { base, person, watch, followed } = driving();
  await person.begin();
  const tab = fakePage("ctx-2");
  watch.handlers!.opened(tab.page);
  await person.end();
  assert.equal(person.page, base.page);
  assert.equal(tab.page.closed, false);
  assert.deepEqual(followed, [tab.page, base.page]);
});

test("a file chooser is told as an event and answered with chooseFiles; an empty list does nothing", async () => {
  const { base, person, events } = driving();
  await person.begin();
  const set: string[][] = [];
  const chooser = {
    isMultiple: () => true,
    setFiles: async (files: string[]) => void set.push(files),
  } as unknown as FileChooser;
  base.open(chooser);
  assert.equal(events[0]?.type, "file-chooser");
  assert.equal((events[0] as { multiple: boolean }).multiple, true);
  await person.chooseFiles(["/tmp/a.png"]);
  await person.chooseFiles(["/tmp/b.png"]);
  assert.deepEqual(set, [["/tmp/a.png"]]);
  base.open(chooser);
  await person.chooseFiles([]);
  assert.deepEqual(set, [["/tmp/a.png"]]);
  await person.end();
  assert.equal(base.listeners.size, 0);
});

test("an HTTP sign-in prompt is told as an `outside` event", async () => {
  const { person, watch, events } = driving();
  await person.begin();
  watch.handlers!.signIn("ctx-1");
  assert.deepEqual(
    events.map((e) => e.type === "outside" && e.kind),
    ["sign-in"],
  );
  await person.end();
});
