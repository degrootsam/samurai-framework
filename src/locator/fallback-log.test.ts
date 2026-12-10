import { test } from "node:test";
import assert from "node:assert/strict";
import { beginFallbackLog, endFallbackLog, noteMatch } from "./fallback-log.js";

const count = (n: number) => () => Promise.resolve(n);

test("a fallback that matched is noted, with whether it was the only one", async () => {
  beginFallbackLog();
  await noteMatch("a", 1, count(1));
  await noteMatch("b", 2, count(2));
  assert.deepEqual(
    [...endFallbackLog()],
    [
      ["a", { fallback: 1, single: true }],
      ["b", { fallback: 2, single: false }],
    ],
  );
});

test("a primary that matches after all is not stale", async () => {
  beginFallbackLog();
  await noteMatch("a", 1, count(1));
  await noteMatch("a", 0, count(1));
  assert.equal(endFallbackLog().size, 0);
});

test("nothing is noted, or counted, outside a test", async () => {
  await noteMatch("a", 1, () => assert.fail("counted"));
  assert.equal(endFallbackLog().size, 0);
});
