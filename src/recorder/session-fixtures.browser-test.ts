import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ReplayError } from "../agent/replay.js";
import { OPTIONS, PAGE, pause } from "../testing/session-setup.js";
import { browserConfig } from "../testing/test-browser.js";
import type { FixtureEvent } from "../types/test.js";
import { recordSpec } from "./session.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

/** `order` gives an output, `broken` fails its setup, `cart` reads its options */
const FIXTURES = `
import { test as base } from ${API};
export const test = base.extend({
  order: [async ({}, use) => { await use({ id: 4812, token: "t" }); }, { outputs: [{ name: "id" }, { name: "token", secret: true }] }],
  broken: async ({}, use) => { throw new Error("POST /orders returned 422"); },
  cartOptions: [{ items: 1 }, { option: true }],
  cart: [async ({ cartOptions }, use) => { await use({ items: cartOptions.items }); }, { outputs: [{ name: "items" }] }],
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

test(
  "a restart writes the new fixtures and options into the test, sets them up again and records no step for the reload",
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
      port: 9484,
      signal: controller.signal,
      onStarted: async ({ restart }) => {
        await restart({
          fixtures: { order: true, cart: true },
          fixtureOptions: { cart: { items: 3 } },
        });
        controller.abort();
      },
    });
    const steps = plain(events).map((e) => `${e.name} ${e.phase} ${e.status}`);
    assert.deepEqual(steps.slice(0, 8), [
      "order setup running",
      "order setup passed",
      "order teardown running",
      "order teardown passed",
      "order setup running",
      "order setup passed",
      "cart setup running",
      "cart setup passed",
    ]);
    assert.deepEqual(
      events.find((e) => e.name === "cart" && e.status === "passed")?.outputs,
      { items: 3 },
    );
    assert.deepEqual(result.use, {
      fixtures: { order: true, cart: true },
      fixtureOptions: { cart: { items: 3 } },
    });
    // the first goto only: the reload is not a step
    assert.equal(
      result.events.filter((e) => JSON.stringify(e).includes('"goto"')).length,
      1,
    );
    assert.match(
      readFileSync(path.join(dir, "tests/buy.spec.ts"), "utf8"),
      /use: \{ fixtures: \{ order: true, cart: true \}, cartOptions: \{ items: 3 \} \}/,
    );
  },
);

test(
  "a typed value or a URL that holds a fixture's output is written as the output, and the test destructures the fixture",
  OPTIONS,
  async () => {
    const { dir, config } = await project();
    const server = createServer((_request, response) => {
      response.setHeader("content-type", "text/html");
      response.end('<label>Order <input name="order"></label>');
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    const controller = new AbortController();
    try {
      await recordSpec({
        projectDir: dir,
        config,
        dataDir: path.join(dir, "data"),
        file: "tests/buy.spec.ts",
        create: "buys",
        use: { fixtures: { order: true } },
        url: `http://127.0.0.1:${port}/orders/4812?ref=4812`,
        headless: true,
        port: 9485,
        signal: controller.signal,
        onStarted: async ({ page }) => {
          await page.getByLabel("Order").fill("4812");
          await pause(600);
          controller.abort();
        },
      });
    } finally {
      server.close();
    }
    const source = readFileSync(path.join(dir, "tests/buy.spec.ts"), "utf8");
    assert.match(source, /async \(\{ page, order \}\) =>/);
    assert.ok(
      source.includes(
        `await page.goto(\`http://127.0.0.1:${port}/orders/\${order.id}?ref=\${order.id}\`);`,
      ),
      source,
    );
    assert.match(source, /\.fill\(order\.id\);/);
    // the secret output is never written
    assert.ok(!source.includes("order.token"), source);
  },
);
