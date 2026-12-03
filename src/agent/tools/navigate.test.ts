import { test } from "node:test";
import assert from "node:assert/strict";
import type { ToolContext } from "./context.js";
import { navigate } from "./navigate.js";
import { OriginPolicy } from "./origins.js";

/** A browser on an empty page, with no base URL and so no allowed site */
function emptyContext() {
  const asked: string[] = [];
  const opened: string[] = [];
  const context = {
    page: {
      url: () => Promise.resolve("about:blank"),
      goto: (href: string) => {
        opened.push(href);
        return Promise.resolve();
      },
    },
    origins: new OriginPolicy([]),
    ask: (question: string) => {
      asked.push(question);
      return Promise.resolve("deny");
    },
    emit: () => undefined,
  } as unknown as ToolContext;
  return { context, asked, opened };
}

test("a whole URL on an empty page with no base URL is checked against the allowed sites, not refused as invalid", async () => {
  const { context, asked, opened } = emptyContext();
  const result = await navigate(context).run({ url: "http://localhost:4793/" });
  assert.equal(result.ok, false);
  assert.match(
    (result as { error: string }).error,
    /http:\/\/localhost:4793 is not allowed/,
  );
  assert.equal(asked.length, 1);
  assert.deepEqual(opened, []);
});

test("a path on an empty page with no base URL has no site to open on", async () => {
  const { context, asked, opened } = emptyContext();
  const result = await navigate(context).run({ url: "/login" });
  assert.equal(result.ok, false);
  assert.match(
    (result as { error: string }).error,
    /"\/login" is not a valid URL or path/,
  );
  assert.deepEqual(asked, []);
  assert.deepEqual(opened, []);
});
