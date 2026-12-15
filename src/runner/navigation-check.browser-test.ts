import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { browserConfig } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = JSON.stringify(path.resolve("src/api.ts"));
const ENV = [
  "SAMURAI_NAVIGATION_HOSTS",
  "SAMURAI_NAVIGATION_MODE",
  "SAMURAI_NAVIGATION_REPORT",
  "NAV_ALLOWED",
  "NAV_OTHER",
];

let server: Server;
let port: number;
let hits: string[] = [];
const sockets = new Set<Socket>();

before(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    res.setHeader("content-type", "text/html");
    // The page loads an image and an iframe from the other host: a page's own requests are never checked
    if (req.url === "/page")
      res.end(
        `<body>allowed<img src="http://localhost:${port}/img"><iframe src="http://localhost:${port}/frame"></iframe></body>`,
      );
    else res.end("<body>ok</body>");
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  // Every interface: the test reaches it both as 127.0.0.1 (allowed) and as localhost (not allowed)
  await new Promise<void>((resolve) => server.listen(0, resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  sockets.forEach((socket) => socket.destroy());
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  hits = [];
});

afterEach(() => {
  for (const name of ENV) delete process.env[name];
});

/** A project with one test that opens the allowed page, then the other host's page, then waits `waitMs` */
function project(waitMs: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-navcheck-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(
    path.join(dir, "samurai.config.ts"),
    `export default ${JSON.stringify({ srcDir: "./specs", timeout: 45000, forbidOnly: false, ...browserConfig() })};`,
  );
  mkdirSync(path.join(dir, "specs"));
  writeFileSync(
    path.join(dir, "specs/nav.spec.ts"),
    `import { test } from ${API};
test("opens an address", async ({ page }) => {
  await page.navigateTo(process.env.NAV_ALLOWED);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await page.navigateTo(process.env.NAV_OTHER).catch(() => {});
  // Unref'd: a wait the stop cut short does not keep the test process alive
  await new Promise((resolve) => setTimeout(resolve, ${waitMs}).unref());
});
`,
  );
  const report = path.join(dir, "reports", "navigation.jsonl");
  process.env.SAMURAI_NAVIGATION_HOSTS = "127.0.0.1, *.example.test";
  process.env.SAMURAI_NAVIGATION_REPORT = report;
  process.env.NAV_ALLOWED = `http://127.0.0.1:${port}/page`;
  process.env.NAV_OTHER = `http://localhost:${port}/other?q=1`;
  return { dir, report };
}

const run = (dir: string) =>
  runTests({
    projectDir: dir,
    dataDir: path.join(dir, "data"),
    headless: true,
    port: 9269,
    workers: 1,
    reportPath: false,
  });

const lines = (file: string) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

test(
  "stop: the navigation to another host is blocked, reported, and ends the test with its message",
  { timeout: 60000 },
  async () => {
    const { dir, report } = project(30000);
    process.env.SAMURAI_NAVIGATION_MODE = "stop";
    const started = Date.now();
    const summary = await run(dir);
    const result = summary.tests[0] as unknown as Record<string, unknown>;
    assert.equal(summary.status, "failed");
    assert.equal(
      result.message,
      `Stopped: the test opened http://localhost:${port}/other?q=1, which isn't a verified address.`,
    );
    // Ended by the stop, not by the 30 s wait in the test
    assert.ok(Date.now() - started < 25000, "the test ended at once");
    assert.ok(!hits.includes("/other?q=1"), "the server never saw it");
    assert.ok(hits.includes("/page"));
    assert.ok(hits.includes("/img"), "the page's image loaded");
    assert.ok(hits.includes("/frame"), "the page's iframe loaded");
    const [line, ...rest] = lines(report);
    assert.equal(rest.length, 0);
    assert.equal(line.url, `http://localhost:${port}/other?q=1`);
    assert.equal(line.host, "localhost");
    assert.equal(line.mode, "stop");
  },
);

test(
  "warn: the navigation to another host goes ahead and is only reported",
  { timeout: 60000 },
  async () => {
    const { dir, report } = project(0);
    const summary = await run(dir);
    assert.equal(summary.status, "success");
    assert.ok(hits.includes("/other?q=1"), "the navigation went ahead");
    const [line, ...rest] = lines(report);
    assert.equal(rest.length, 0);
    assert.equal(line.host, "localhost");
    assert.equal(line.mode, "warn");
  },
);
