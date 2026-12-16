import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ReplayError } from "../agent/replay.js";
import { OPTIONS, PAGE } from "../testing/session-setup.js";
import { browserConfig } from "../testing/test-browser.js";
import type { FixtureEvent } from "../types/test.js";
import { recordSpec } from "./session.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

/** `order` gives an output, `broken` fails its setup */
const FIXTURES = `
import { test as base } from ${API};
export const test = base.extend({
  order: [async ({}, use) => { await use({ id: 4812, token: "t" }); }, { outputs: [{ name: "id" }, { name: "token", secret: true }] }],
  broken: async ({}, use) => { throw new Error("POST /orders returned 422"); },
});
`;

/** A project with the two fixtures in `config.fixtures` */
async function project() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "record-fixtures-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(path.join(dir, "fixtures.ts"), FIXTURES);
  mkdirSync(path.join(dir, "tests"));
  // The new test goes into a spec that imports the framework from the workspace, which the project has no copy of
  writeFileSync(
    path.join(dir, "tests/buy.spec.ts"),
    `import { expect, test } from ${API};\n`,
  );
  const shop = (await import(path.join(dir, "fixtures.ts"))).test;
  return {
    dir,
    config: { ...browserConfig(), srcDir: "./tests", fixtures: [shop] },
  };
}

/** The events without their times, which vary */
const plain = (events: FixtureEvent[]) =>
  events.map(({ durationMs: _time, ...rest }) => rest);

test(
  "a new recording writes the chosen fixtures into the test, sets them up first and tears them down when it stops",
  OPTIONS,
  async () => {
    const { dir, config } = await project();
    const events: FixtureEvent[] = [];
    const controller = new AbortController();
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/buy.spec.ts",
      create: "buys",
      use: { fixtures: { order: true } },
      onFixture: (event) => events.push(event),
      url: PAGE,
      headless: true,
      port: 9481,
      signal: controller.signal,
      onStarted: () => {
        // set up before the recording started
        assert.equal(events.length, 2);
        controller.abort();
      },
    });
    assert.deepEqual(plain(events), [
      { name: "order", phase: "setup", status: "running" },
      {
        name: "order",
        phase: "setup",
        status: "passed",
        outputs: { id: 4812 },
        secretOutputs: ["token"],
      },
      { name: "order", phase: "teardown", status: "running" },
      { name: "order", phase: "teardown", status: "passed" },
    ]);
    assert.deepEqual(result.use, { fixtures: { order: true } });
    assert.match(
      readFileSync(path.join(dir, "tests/buy.spec.ts"), "utf8"),
      /test\("buys", \{ use: \{ fixtures: \{ order: true \} \} \}, async/,
    );
  },
);

test(
  "a fixture whose setup fails ends the recording before it starts, unless the recording goes without it",
  OPTIONS,
  async () => {
    const { dir, config } = await project();
    const events: FixtureEvent[] = [];
    const base = {
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/buy.spec.ts",
      create: "buys",
      use: { fixtures: { order: true, broken: true } },
      url: PAGE,
      headless: true,
      port: 9482,
    };
    await assert.rejects(
      recordSpec({
        ...base,
        onFixture: (event) => events.push(event),
        onStarted: () => assert.fail("the recording must not start"),
      }),
      (error: Error) =>
        error instanceof ReplayError &&
        /POST \/orders returned 422/.test(error.message),
    );
    const failed = plain(events).find((e) => e.status === "failed");
    assert.deepEqual(failed, {
      name: "broken",
      phase: "setup",
      status: "failed",
      error: "POST /orders returned 422",
    });
    // the one set up before it was cleaned up
    assert.ok(
      plain(events).some(
        (e) =>
          e.name === "order" && e.phase === "teardown" && e.status === "passed",
      ),
    );

    const controller = new AbortController();
    const result = await recordSpec({
      ...base,
      port: 9483,
      without: ["broken"],
      signal: controller.signal,
      onStarted: () => controller.abort(),
    });
    // the test keeps the fixture it went without
    assert.deepEqual(result.use, { fixtures: { order: true, broken: true } });
  },
);
