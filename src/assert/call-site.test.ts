import { test } from "node:test";
import assert from "node:assert/strict";
import Page from "../browser/page.js";
import { expect } from "./expect.js";
import { withCallSite } from "./call-site.js";
import { bool, locatorWith } from "../testing/expect-locator-setup.js";

/** The line of this file that calls it */
function lineHere(): number {
  const caller = new Error().stack!.split("\n")[2]!;
  return Number(/call-site\.test\.ts:(\d+)/.exec(caller)![1]);
}

/** The rejection of `check` */
async function failure(check: Promise<void>): Promise<Error> {
  try {
    await check;
  } catch (err) {
    return err as Error;
  }
  throw new Error("the check passed");
}

function fakePage(url: string): Page {
  const page = Object.create(Page.prototype) as Page;
  Object.defineProperty(page, "url", { value: async () => url });
  Object.defineProperty(page, "closed", { value: false });
  return page;
}

test("a failed locator check's stack has the test's line and its message unchanged", async () => {
  const { locator } = locatorWith("div", bool(false));
  // prettier-ignore
  const [err, line] = [await failure(expect(locator).toBeVisible({ timeout: 0 })), lineHere()];
  assert.match(err.message, /^expect\(locator\)\.toBeVisible/);
  assert.match(err.stack!, new RegExp(`call-site\\.test\\.ts:${line}:`));
  assert.equal(
    err.stack!.split("\n")[0],
    `${err.name}: ${err.message.split("\n")[0]}`,
  );
});

test("a failed page check's stack has the test's line", async () => {
  const page = fakePage("https://x.com/a");
  // prettier-ignore
  const [err, line] = [await failure(expect(page).toHaveURL("https://x.com/b", { timeout: 0 })), lineHere()];
  assert.match(err.stack!, new RegExp(`call-site\\.test\\.ts:${line}:`));
});

test("a failed toPass's stack has the test's line", async () => {
  // prettier-ignore
  const [err, line] = [await failure(expect(() => expect(1).toBe(2)).toPass()), lineHere()];
  assert.match(err.stack!, new RegExp(`call-site\\.test\\.ts:${line}:`));
});

test("withCallSite leaves the framework's frames and repeated frames out, and non-errors alone", () => {
  const site = new Error();
  site.stack = [
    "Error",
    "    at track (/x/node_modules/fw/dist/assert/pending-assertions.js:40:16)",
    "    at processTicksAndRejections (node:internal/process/task_queues:95:5)",
    "    at /x/tests/a.spec.ts:7:3",
  ].join("\n");
  const fwRoot = new URL("..", import.meta.url).pathname;
  site.stack = site.stack.replace("/x/node_modules/fw/dist/", fwRoot);
  const err = new Error("boom");
  err.stack = "Error: boom\n    at read (/fw/dist/x.js:1:1)";
  withCallSite(err, site);
  assert.equal(
    err.stack,
    "Error: boom\n    at read (/fw/dist/x.js:1:1)\n    at /x/tests/a.spec.ts:7:3",
  );
  withCallSite(err, site);
  assert.equal(err.stack.split("a.spec.ts").length, 2);
  assert.equal(withCallSite("text", site), "text");
});
