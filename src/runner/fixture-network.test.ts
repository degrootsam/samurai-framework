import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { closeFixtureCheck, openFixtureCheck } from "./fixture-check-sink.js";
import { parseFixtureFile } from "./fixture-files.js";
import { networkFixture, networkRules } from "./fixture-network.js";

const fileWith = (options: unknown, extra: object = {}, dir = "/p/fixtures") =>
  parseFixtureFile(
    path.join(dir, "mocks.fixture.json"),
    JSON.stringify({ kind: "network", name: "mocks", options, ...extra }),
  );

describe("networkRules", () => {
  test("reads the rules in order", () => {
    const rules = [
      {
        url: "**/pay",
        action: "fulfill",
        status: 503,
        json: { error: "down" },
      },
      { url: "**/slow", action: "delay", delayMs: 10 },
      { url: "**/ads/**", action: "abort" },
    ];
    assert.deepEqual(networkRules(fileWith({ rules }), { rules }), rules);
  });

  test("refuses a rule it cannot apply, naming the file and the rule", () => {
    const one = (rule: unknown) => {
      const file = fileWith({});
      return () => networkRules(file, { rules: [rule] });
    };
    assert.throws(
      one(1),
      /mocks\.fixture\.json: options\.rules\[0\] must be an object/,
    );
    assert.throws(
      one({ action: "abort" }),
      /rules\[0\]\.url must be a URL pattern/,
    );
    assert.throws(
      one({ url: "x", action: "block" }),
      /action must be fulfill, abort or delay/,
    );
    assert.throws(
      one({ url: "x", action: "fulfill", status: 2.5 }),
      /status must be a whole number/,
    );
    assert.throws(
      one({ url: "x", action: "fulfill", json: 1, bodyFile: "a" }),
      /json or bodyFile, not both/,
    );
    assert.throws(
      one({ url: "x", action: "fulfill", headers: { a: 1 } }),
      /headers must map names to text/,
    );
    assert.throws(
      one({ url: "x", action: "delay", delayMs: -1 }),
      /delayMs must be a number/,
    );
    assert.throws(
      one({ url: "x", action: "abort", method: "GET" }),
      /unknown key "method"/,
    );
    assert.throws(
      () => networkRules(fileWith({}), { har: { file: "a.har" } }),
      /HAR file is not supported yet/,
    );
    assert.throws(
      () => networkRules(fileWith({}), { rules: {} }),
      /options\.rules must be a list/,
    );
  });
});

/** A page that records its routes, and a route that records how it was answered */
function fakePage() {
  const routes: { url: string; handler: (route: unknown) => Promise<void> }[] =
    [];
  return {
    routes,
    page: {
      route: async (
        url: string,
        handler: (route: unknown) => Promise<void>,
      ) => {
        routes.push({ url, handler });
      },
    },
  };
}
const fakeRoute = () => {
  const calls: [string, unknown?][] = [];
  return {
    calls,
    route: {
      fulfill: async (options: unknown) =>
        void calls.push(["fulfill", options]),
      abort: async () => void calls.push(["abort"]),
      continue: async () => void calls.push(["continue"]),
    },
  };
};

describe("networkFixture", () => {
  test("is a test fixture on the page with the file's label", () => {
    const def = networkFixture(
      fileWith({}, { label: "Mocks", icon: "wifi-off" }),
    );
    assert.equal(def.name, "mocks");
    assert.deepEqual(def.deps, ["page"]);
    assert.equal(def.scope, "test");
    assert.equal(def.label, "Mocks");
    assert.equal(def.icon, "wifi-off");
  });

  test("refuses a broken rule of any environment before a test runs", () => {
    assert.throws(
      () =>
        networkFixture(
          fileWith({}, { environments: { prod: { rules: [{ url: "x" }] } } }),
        ),
      /action must be fulfill, abort or delay/,
    );
  });

  test("routes each rule before the test, and answers as the rule says", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "network-fixture-"));
    writeFileSync(path.join(dir, "body.txt"), "hello");
    const def = networkFixture(
      fileWith(
        {
          rules: [
            {
              url: "**/pay",
              action: "fulfill",
              status: 503,
              json: { e: 1 },
              headers: { a: "b" },
            },
            { url: "**/file", action: "fulfill", bodyFile: "body.txt" },
            { url: "**/ads", action: "abort" },
            { url: "**/slow", action: "delay", delayMs: 1 },
          ],
        },
        {},
        dir,
      ),
    );
    const { page, routes } = fakePage();
    let used = false;
    await def.setup!({ page }, async (value) => {
      used = true;
      assert.equal(value, undefined);
    });
    assert.equal(used, true);
    assert.deepEqual(
      routes.map((r) => r.url),
      ["**/pay", "**/file", "**/ads", "**/slow"],
    );
    const answers = [];
    for (const { handler } of routes) {
      const { route, calls } = fakeRoute();
      await handler(route);
      answers.push(calls);
    }
    assert.deepEqual(answers[0], [
      ["fulfill", { status: 503, headers: { a: "b" }, json: { e: 1 } }],
    ]);
    assert.equal(
      String((answers[1]![0]![1] as { body: Buffer }).body),
      "hello",
    );
    assert.deepEqual(answers[2], [["abort"]]);
    assert.deepEqual(answers[3], [["continue"]]);
  });
});

describe("networkFixture in a check", () => {
  test("tells the check how many rules it applied", async () => {
    const heard: string[] = [];
    openFixtureCheck({
      line: () => undefined,
      rule: () => undefined,
      summary: (text) => heard.push(text),
    });
    try {
      for (const rules of [
        [{ url: "**/pay", action: "abort" }],
        [
          { url: "**/pay", action: "abort" },
          { url: "**/ads", action: "abort" },
        ],
      ])
        await networkFixture(fileWith({ rules })).setup!(
          { page: fakePage().page },
          async () => undefined,
        );
    } finally {
      closeFixtureCheck();
    }
    assert.deepEqual(heard, ["1 rule applied", "2 rules applied"]);
  });
});
