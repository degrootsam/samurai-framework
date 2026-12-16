import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { main } from "../cli/main.js";
import { io } from "../testing/cli-io.js";
import { testBrowser } from "../testing/test-browser.js";
import type { FixtureCheckEvent } from "./fixture-check.js";
import { checkFixture } from "./run.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

let server: Server;
let base: string;
const deleted: string[] = [];
/** The paths the shop's server was asked for */
const hits: string[] = [];

before(async () => {
  // A shop: orders are made and removed over its API; its start page asks two API endpoints
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    if (req.url === "/api/live") return res.end("live");
    if (req.method === "POST" && req.url === "/orders")
      return res
        .writeHead(201, { "content-type": "application/json" })
        .end('{"id":"o-42"}');
    if (req.method === "DELETE" && req.url?.startsWith("/orders/")) {
      deleted.push(req.url);
      return res.writeHead(204).end();
    }
    if (req.url === "/")
      return res
        .setHeader("content-type", "text/html")
        .end(
          `<!doctype html><h1>Shop</h1><script>fetch("/api/pay").catch(() => {}); fetch("/api/stock").catch(() => {});</script>`,
        );
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

const FIXTURES = `
import { test as base } from ${API};
export const test = base.extend({
  order: [
    async ({ request }, use) => {
      const made = await request.post("/orders");
      const { id } = await made.json();
      await use({ id, token: "tok-1" });
      await request.delete("/orders/" + id);
    },
    { outputs: [{ name: "id" }, { name: "token", secret: true }] },
  ],
  broken: async ({}, use) => {
    throw new Error("no stock left");
  },
  quiet: async ({}, use) => {
    await use(1);
  },
  leaky: async ({}, use) => {
    await use(1);
    throw new Error("cleanup failed with s3cr3t-value");
  },
});
`;

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-fixture-check-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(path.join(dir, "fixtures.ts"), FIXTURES);
  writeFileSync(
    path.join(dir, "samurai.config.ts"),
    `import { test as shop } from "./fixtures.ts";
export default {
  timeout: 30000, expect: { timeout: 2000 },
  browsers: [${JSON.stringify(testBrowser())}], fixtures: [shop],
  environments: { staging: { baseURL: ${JSON.stringify(base)} } },
};`,
  );
  writeFileSync(
    path.join(dir, ".env.staging"),
    "SAMURAI_SECRET_PASSWORD=s3cr3t-value\n",
  );
  mkdirSync(path.join(dir, "fixtures"));
  writeFileSync(
    path.join(dir, "fixtures/shopDown.fixture.json"),
    JSON.stringify({
      kind: "network",
      name: "shopDown",
      options: {
        rules: [
          { url: "**/api/pay", action: "fulfill", json: { ok: false } },
          { url: "**/api/stock", action: "abort" },
        ],
      },
    }),
  );
  // The shop as a HAR file: its start page asks the cart, which is in the file, and a live endpoint, which is not
  mkdirSync(path.join(dir, "fixtures/har"));
  const answered = (url: string, mimeType: string, text: string) => ({
    request: { method: "GET", url, headers: [] },
    response: {
      status: 200,
      headers: [{ name: "Content-Type", value: mimeType }],
      content: { mimeType, text },
    },
  });
  writeFileSync(
    path.join(dir, "fixtures/har/shop.har"),
    JSON.stringify({
      log: {
        version: "1.2",
        entries: [
          answered(
            `${base}/`,
            "text/html",
            `<!doctype html><link rel="icon" href="data:,"><h1>Shop from the file</h1><script>fetch("/api/cart").catch(() => {}); fetch("/api/live").catch(() => {});</script>`,
          ),
          answered(`${base}/api/cart`, "application/json", '{"items":2}'),
        ],
      },
    }),
  );
  for (const [name, notFound] of [
    ["shopFromFile", "abort"],
    ["shopFromFileLive", "continue"],
  ])
    writeFileSync(
      path.join(dir, `fixtures/${name}.fixture.json`),
      JSON.stringify({
        kind: "network",
        name,
        options: {
          har: "har/shop.har",
          ...(notFound === "continue" && { notFound }),
        },
      }),
    );
  writeFileSync(
    path.join(dir, "fixtures/shopGone.fixture.json"),
    JSON.stringify({
      kind: "network",
      name: "shopGone",
      options: { har: "har/gone.har" },
    }),
  );
  return dir;
}

const check = (
  dir: string,
  name: string,
  port: number,
  events?: FixtureCheckEvent[],
) =>
  checkFixture({
    projectDir: dir,
    dataDir: path.join(dir, "data"),
    environment: "staging",
    name,
    port,
    ...(events && { onEvent: (event) => events.push(event) }),
  });

const texts = (log: { text: string }[]) => log.map((line) => line.text);

test(
  "checkFixture sets a code fixture up and down, with its outputs and the requests it made",
  { timeout: 120000 },
  async () => {
    const dir = project();
    const events: FixtureCheckEvent[] = [];
    const result = await check(dir, "order", 9861, events);
    assert.equal(result.status, "passed", JSON.stringify(result));
    assert.equal(result.failedIn, undefined);
    assert.equal(result.environment, "staging");
    assert.equal(result.setup.status, "passed");
    assert.equal(result.teardown.status, "passed");
    assert.equal(result.setup.summary, "POST /orders");
    assert.equal(result.teardown.summary, "DELETE /orders/o-42");
    assert.deepEqual(result.outputs, { id: "o-42" });
    assert.deepEqual(result.secretOutputs, ["token"]);
    assert.deepEqual(texts(result.log), [
      "POST /orders → 201",
      "DELETE /orders/o-42 → 204",
    ]);
    assert.ok(result.log.every((line) => line.at > Date.now() - 120000));
    assert.equal(result.network, undefined);
    assert.deepEqual(deleted, ["/orders/o-42"]);
    assert.deepEqual(
      events.map((event) =>
        event.type === "phase"
          ? `${event.phase} ${event.status}${event.summary ? `: ${event.summary}` : ""}`
          : event.text,
      ),
      [
        "setup running",
        "POST /orders → 201",
        "setup passed: POST /orders",
        "teardown running",
        "DELETE /orders/o-42 → 204",
        "teardown passed: DELETE /orders/o-42",
      ],
    );
  },
);

test(
  "checkFixture reports a setup that fails, with teardown not run, and a teardown that fails, masked",
  { timeout: 120000 },
  async () => {
    const dir = project();
    const broken = await check(dir, "broken", 9862);
    assert.equal(broken.status, "failed");
    assert.equal(broken.failedIn, "setup");
    // The checked fixture's own error, without its name
    assert.equal(broken.setup.error, "no stock left");
    assert.equal(broken.setup.summary, undefined);
    assert.deepEqual(broken.teardown, { status: "not-run" });

    const quiet = await check(dir, "quiet", 9862);
    assert.equal(quiet.status, "passed", JSON.stringify(quiet));
    assert.equal(quiet.setup.summary, undefined);
    assert.equal(quiet.teardown.summary, "Nothing to clean up");

    const leaky = await check(dir, "leaky", 9862);
    assert.equal(leaky.status, "failed");
    assert.equal(leaky.failedIn, "teardown");
    assert.equal(leaky.setup.status, "passed");
    assert.equal(leaky.teardown.status, "failed");
    assert.match(leaky.teardown.error ?? "", /cleanup failed with ••••/);
    assert.equal(leaky.teardown.summary, undefined);
    assert.doesNotMatch(leaky.teardown.error ?? "", /s3cr3t/);
  },
);

test(
  "checkFixture opens the base URL for a network fixture and counts what its rules did",
  { timeout: 120000 },
  async () => {
    const dir = project();
    const result = await check(dir, "shopDown", 9863);
    assert.equal(result.status, "passed", JSON.stringify(result));
    assert.deepEqual(result.network, { fulfilled: 1, aborted: 1, delayed: 0 });
    assert.equal(result.setup.summary, "2 rules applied");
    assert.equal(result.teardown.summary, "Rules removed");
    const log = texts(result.log);
    assert.ok(log.includes("open /"), log.join("\n"));
    assert.ok(log.includes("GET /api/pay → 200"), log.join("\n"));
    assert.ok(
      log.some((line) => line.startsWith("GET /api/stock → failed")),
      log.join("\n"),
    );
  },
);

test(
  "checkFixture replays a HAR fixture: answers from the file, blocks or sends on what is not in it, and counts both",
  { timeout: 120000 },
  async () => {
    const dir = project();
    hits.length = 0;
    const blocked = await check(dir, "shopFromFile", 9866);
    assert.equal(blocked.status, "passed", JSON.stringify(blocked));
    assert.deepEqual(blocked.har, { fromFile: 2, notInFile: 1, blocked: true });
    assert.equal(blocked.network, undefined);
    assert.equal(blocked.setup.summary, "2 requests in the file");
    assert.equal(blocked.teardown.summary, "Nothing to clean up");
    let log = texts(blocked.log);
    assert.ok(log.includes("GET / → from file 200"), log.join("\n"));
    assert.ok(log.includes("GET /api/cart → from file 200"), log.join("\n"));
    assert.ok(
      log.includes("GET /api/live → not in file, blocked"),
      log.join("\n"),
    );
    // Each request is logged once, by the replay
    assert.equal(log.filter((line) => line.includes("/api/live")).length, 1);
    assert.deepEqual(hits, [], "the server was never asked");

    const sent = await check(dir, "shopFromFileLive", 9866);
    assert.equal(sent.status, "passed", JSON.stringify(sent));
    assert.deepEqual(sent.har, { fromFile: 2, notInFile: 1, blocked: false });
    log = texts(sent.log);
    assert.ok(
      log.includes("GET /api/live → not in file, let through"),
      log.join("\n"),
    );
    assert.deepEqual(hits, ["/api/live"]);

    const gone = await check(dir, "shopGone", 9866);
    assert.equal(gone.status, "failed");
    assert.equal(
      gone.setup.error,
      "shopGone.fixture.json: options.har: har/gone.har isn't in the project",
    );
  },
);

test(
  "samurai fixtures check prints the phases, the outputs with secret ones hidden and the log, and exits 1 on a failure",
  { timeout: 120000 },
  async () => {
    const dir = project();
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const passed = io();
      const env = ["-e", "staging", "--port", "9864"];
      assert.equal(
        await main(["fixtures", "check", "order", ...env], passed.target),
        0,
        passed.err(),
      );
      assert.match(passed.out(), /^✔ order in staging: passed \(\d+\.\ds\)\n/);
      assert.match(
        passed.out(),
        /\n {2}✔ setup passed \(\d+\.\ds\) POST \/orders\n/,
      );
      assert.match(
        passed.out(),
        /\n {2}✔ teardown passed \(\d+\.\ds\) DELETE \/orders\/o-42\n/,
      );
      assert.match(
        passed.out(),
        /\nOutputs:\n {2}id = "o-42"\n {2}token = ••••\n/,
      );
      assert.match(
        passed.out(),
        /\nLog:\n {2}\d\d:\d\d:\d\d {2}POST \/orders → 201\n/,
      );
      const failed = io();
      assert.equal(
        await main(["fixtures", "check", "broken", ...env], failed.target),
        1,
      );
      assert.match(failed.out(), /✖ broken in staging: failed in setup/);
      assert.match(failed.out(), /- teardown not-run\n/);
      const replayed = io();
      assert.equal(
        await main(
          ["fixtures", "check", "shopFromFile", ...env],
          replayed.target,
        ),
        0,
        replayed.err(),
      );
      assert.match(
        replayed.out(),
        /\n {2}✔ setup passed \(\d+\.\ds\) 2 requests in the file\n/,
      );
      assert.match(
        replayed.out(),
        /\nNetwork: 2 from the file, 1 not in the file \(blocked\)\n/,
      );
    } finally {
      process.chdir(previous);
    }
  },
);
