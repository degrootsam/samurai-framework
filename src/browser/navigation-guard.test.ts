import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import logger from "../logger/index.js";
import type { NavigationPolicy } from "../network/navigation-policy.js";
import { Router } from "../network/router.js";
import {
  autoReply,
  FakeWebSocket,
  makeConnector,
  tick,
} from "../testing/fake-websocket.js";
import { ContextTree } from "./context-tree.js";
import { NavigationGuard } from "./navigation-guard.js";

const TREE = [
  {
    context: "top",
    parent: null,
    children: [{ context: "frame", parent: "top", children: [] }],
  },
];

const stops: Array<() => void> = [];
beforeEach(() => {
  mock.method(logger, "warn", () => logger);
  mock.method(logger, "error", () => logger);
});
afterEach(() => {
  mock.restoreAll();
  stops.splice(0).forEach((stop) => stop());
});

async function setup(policy: Partial<NavigationPolicy> = {}) {
  const ws = new FakeWebSocket();
  const connector = makeConnector(ws);
  let intercepts = 0;
  stops.push(
    autoReply(ws, {
      "browsingContext.getTree": () => ({ contexts: TREE }),
      "network.addIntercept": () => ({ intercept: `i${++intercepts}` }),
    }),
  );
  const guard = await NavigationGuard.start(connector, {
    hosts: ["example.com", "*.shop.test"],
    mode: "warn",
    ...policy,
  });
  const commands = (method: string) =>
    ws.sent.filter((m) => m.method === method).map((m) => m.params as any);
  const request = (
    id: string,
    url: string,
    extra: {
      context?: string;
      navigation?: string | null;
      intercepts?: string[];
      destination?: string;
    } = {},
  ) =>
    ws.emitEvent("network.beforeRequestSent", {
      context: extra.context ?? "top",
      isBlocked: (extra.intercepts ?? []).length > 0,
      ...(extra.intercepts && { intercepts: extra.intercepts }),
      navigation: extra.navigation === undefined ? "nav-1" : extra.navigation,
      redirectCount: 0,
      timestamp: 0,
      request: {
        request: id,
        url,
        method: "GET",
        headers: [],
        cookies: [],
        headersSize: 0,
        bodySize: null,
        destination: extra.destination ?? "document",
        initiatorType: null,
        timings: {},
      },
    });
  return { ws, connector, guard, commands, request };
}

const reportFile = () =>
  path.join(
    mkdtempSync(path.join(tmpdir(), "samurai-nav-")),
    "out",
    "nav.jsonl",
  );
const reportLines = (file: string) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

describe("warn mode", () => {
  it("listens without holding any request", async () => {
    const { commands } = await setup();
    assert.equal(commands("network.addIntercept").length, 0);
    assert.ok(
      commands("session.subscribe").some((params) =>
        params.events.includes("network.beforeRequestSent"),
      ),
    );
  });

  it("reports a top-level navigation to a host that is not allowed, and lets it go ahead", async () => {
    const report = reportFile();
    const { request, commands, guard } = await setup({ report });
    request("r1", "https://evil.test/page");
    request("r2", "https://www.shop.test/");
    await tick(5);
    const [line, ...rest] = reportLines(report);
    assert.equal(rest.length, 0);
    assert.deepEqual(
      { ...line, at: undefined },
      {
        url: "https://evil.test/page",
        host: "evil.test",
        mode: "warn",
        at: undefined,
      },
    );
    assert.ok(!Number.isNaN(Date.parse(line.at)));
    assert.equal(commands("network.failRequest").length, 0);
    assert.equal(commands("network.continueRequest").length, 0);
    const stopped = await Promise.race([
      guard.stopped,
      tick(5).then(() => "no"),
    ]);
    assert.equal(stopped, "no");
  });

  it("does not report a page's own requests, iframes or about: pages", async () => {
    const report = reportFile();
    const { request } = await setup({ report });
    request("r1", "https://cdn.evil.test/app.js", {
      navigation: null,
      destination: "script",
    });
    request("r2", "https://ads.evil.test/frame", { context: "frame" });
    request("r3", "https://ads.evil.test/frame2", {
      context: "new-frame",
      destination: "iframe",
    });
    request("r4", "about:blank");
    await tick(5);
    assert.throws(() => readFileSync(report), /ENOENT/);
  });
});

describe("stop mode", () => {
  it("holds every request of every context with one intercept", async () => {
    const { commands } = await setup({ mode: "stop" });
    assert.deepEqual(commands("network.addIntercept"), [
      { phases: ["beforeRequestSent"] },
    ]);
  });

  it("fails a navigation to a host that is not allowed, reports it and stops the test", async () => {
    const report = reportFile();
    const { request, commands, guard } = await setup({ mode: "stop", report });
    request("r1", "https://evil.test/login?x=1", { intercepts: ["i1"] });
    await tick(5);
    assert.deepEqual(commands("network.failRequest"), [{ request: "r1" }]);
    assert.equal(commands("network.continueRequest").length, 0);
    assert.equal(
      (await guard.stopped).message,
      "Stopped: the test opened https://evil.test/login?x=1, which isn't a verified address.",
    );
    assert.equal(reportLines(report)[0].mode, "stop");
  });

  it("lets every allowed request continue: navigations, a page's requests and iframes", async () => {
    const { request, commands } = await setup({ mode: "stop" });
    request("r1", "https://example.com/", { intercepts: ["i1"] });
    request("r2", "https://evil.test/x.js", {
      intercepts: ["i1"],
      navigation: null,
      destination: "script",
    });
    request("r3", "https://evil.test/frame", {
      intercepts: ["i1"],
      context: "frame",
    });
    request("r4", "data:text/html,hi", { intercepts: ["i1"] });
    await tick(5);
    assert.deepEqual(
      commands("network.continueRequest").map((p) => p.request),
      ["r1", "r2", "r3", "r4"],
    );
    assert.equal(commands("network.failRequest").length, 0);
  });

  it("leaves a request alone that another intercept also holds", async () => {
    const { request, commands } = await setup({ mode: "stop" });
    request("r1", "https://example.com/", { intercepts: ["i1", "route-1"] });
    request("r2", "https://other.test/", { intercepts: ["route-1"] });
    await tick(5);
    assert.equal(commands("network.continueRequest").length, 0);
  });

  it("a page's route leaves a stopped navigation to the guard", async () => {
    const { request, commands, connector } = await setup({ mode: "stop" });
    const tree = await ContextTree.create(connector);
    const router = new Router(connector, tree, "top");
    let routed = 0;
    await router.route("**", (route) => {
      routed++;
      return route.continue();
    });
    // The router's intercept is i2
    request("r1", "https://evil.test/", { intercepts: ["i1", "i2"] });
    request("r2", "https://example.com/", { intercepts: ["i1", "i2"] });
    await tick(10);
    assert.deepEqual(commands("network.failRequest"), [{ request: "r1" }]);
    assert.deepEqual(
      commands("network.continueRequest").map((p) => p.request),
      ["r2"],
    );
    assert.equal(routed, 1);
    await router.dispose();
  });

  it("only the first stopped navigation decides the message", async () => {
    const { request, guard } = await setup({ mode: "stop" });
    request("r1", "https://one.test/", { intercepts: ["i1"] });
    request("r2", "https://two.test/", { intercepts: ["i1"] });
    assert.match((await guard.stopped).message, /one\.test/);
  });

  it("dispose lets go: the intercept is removed", async () => {
    const { guard, commands } = await setup({ mode: "stop" });
    await guard.dispose();
    assert.deepEqual(commands("network.removeIntercept"), [
      { intercept: "i1" },
    ]);
  });
});
