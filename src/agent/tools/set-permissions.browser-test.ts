import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type Page from "../../browser/page.js";
import { parseSpec } from "../../steps/parse.js";
import { agentRunFixture, ended, OPTIONS } from "../../testing/agent-run.js";

const fx = agentRunFixture(9702);

const HERE = { latitude: 52.37, longitude: 4.9 };
const READ = `async () => ({
  state: (await navigator.permissions.query({ name: "geolocation" })).state,
  position: await new Promise((resolve) => navigator.geolocation.getCurrentPosition(
    (p) => resolve([p.coords.latitude, p.coords.longitude]),
    (e) => resolve("error " + e.code),
    { timeout: 2000 })),
})`;

test(
  "with the person's yes, setPermissions writes the test's own use and the live page has the permission and the place",
  OPTIONS,
  async () => {
    let page: Page | undefined;
    let seen: unknown;
    const { session, file } = fx.start(
      [
        {
          calls: [
            {
              name: "setPermissions",
              args: {
                permissions: ["geolocation"],
                location: HERE,
                reason: "The store finder asks where you are.",
              },
            },
          ],
        },
        { calls: [{ name: "ask", args: { question: "Looks right?" } }] },
        { calls: [{ name: "finish", args: { summary: "done" } }] },
      ],
      {},
      (event, get) => {
        if (event.type !== "question") return;
        if (event.permissions)
          return queueMicrotask(() => get().answer(event.id, "allow"));
        void page!
          .evaluate(READ)
          .then((read) => (seen = read))
          .finally(() => get().answer(event.id, "yes"));
      },
      (opened) => (page = opened),
    );
    const result = await session.result;
    ended(result, "finished");
    assert.deepEqual(seen, {
      state: "granted",
      position: [HERE.latitude, HERE.longitude],
    });
    assert.deepEqual(parseSpec(readFileSync(file, "utf8"))[0]!.use, {
      permissions: ["geolocation"],
      geolocation: HERE,
    });
    assert.deepEqual(result.permissions, {
      before: {},
      after: { permissions: ["geolocation"], geolocation: HERE },
      reason: "The store finder asks where you are.",
    });
  },
);
