import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { closeFixtureCheck, openFixtureCheck } from "./fixture-check-sink.js";
import { parseFixtureFile } from "./fixture-files.js";
import { networkFixture, networkOptions } from "./fixture-network.js";

const fileWith = (options: unknown, extra: object = {}, dir = "/p/fixtures") =>
  parseFixtureFile(
    path.join(dir, "mocks.fixture.json"),
    JSON.stringify({ kind: "network", name: "mocks", options, ...extra }),
  );

describe("networkOptions", () => {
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
    assert.deepEqual(networkOptions(fileWith({ rules }), { rules }), { rules });
  });

  test("refuses a rule it cannot apply, naming the file and the rule", () => {
    const one = (rule: unknown) => {
      const file = fileWith({});
      return () => networkOptions(file, { rules: [rule] });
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
      () => networkOptions(fileWith({}), { rules: {} }),
      /options\.rules must be a list/,
    );
  });

  test("reads a HAR file to replay, blocking what is not in it unless told otherwise", () => {
    const file = fileWith({});
    assert.deepEqual(networkOptions(file, { har: "har/shop.har" }), {
      har: "har/shop.har",
      notFound: "abort",
    });
    assert.deepEqual(
      networkOptions(file, { har: "har/shop.har", notFound: "continue" }),
      { har: "har/shop.har", notFound: "continue" },
    );
    assert.deepEqual(networkOptions(file, {}), { rules: [] });
  });

  test("refuses HAR options it cannot apply", () => {
    const file = fileWith({});
    assert.throws(
      () => networkOptions(file, { har: "a.har", rules: [] }),
      /^Error: mocks\.fixture\.json: options: give rules or har, not both$/,
    );
    assert.throws(
      () => networkOptions(file, { har: { file: "a.har" } }),
      /options\.har must be the path of a HAR file/,
    );
    assert.throws(
      () => networkOptions(file, { har: "a.har", notFound: "fallback" }),
      /options\.notFound must be "abort" or "continue"/,
    );
    assert.throws(
      () => networkOptions(file, { notFound: "abort" }),
      /options\.notFound only goes with options\.har/,
    );
  });

  test("refuses rules and a HAR file together across the file and an environment", () => {
    assert.throws(
      () =>
        networkFixture(
          fileWith({ rules: [] }, { environments: { prod: { har: "a.har" } } }),
        ),
      /give rules or har, not both/,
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
const fakeRoute = (method = "GET", url = "https://shop.test/") => {
  const calls: [string, unknown?][] = [];
  return {
    calls,
    route: {
      request: () => ({ id: "r1", method, url }),
      fallback: async () => void calls.push(["fallback"]),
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

/** A project folder with `har/shop.har` next to the fixture file */
function harProject(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "network-har-"));
  mkdirSync(path.join(dir, "har"));
  writeFileSync(
    path.join(dir, "har/shop.har"),
    JSON.stringify({
      log: {
        entries: [
          {
            request: { method: "GET", url: "https://shop.test/api/cart" },
            response: {
              status: 200,
              headers: [{ name: "Content-Type", value: "application/json" }],
              content: { text: '{"items":2}' },
            },
          },
        ],
      },
    }),
  );
  writeFileSync(path.join(dir, "har/notes.har"), "just notes");
  return dir;
}

describe("networkFixture replaying a HAR file", () => {
  const answers = async (har: object, method: string, url: string) => {
    const dir = harProject();
    const { page, routes } = fakePage();
    await networkFixture(fileWith(har, {}, dir)).setup!(
      { page },
      async () => undefined,
    );
    assert.deepEqual(
      routes.map((r) => r.url),
      ["**"],
    );
    const { route, calls } = fakeRoute(method, url);
    await routes[0]!.handler(route);
    return calls;
  };

  test("answers a request that is in the file from the file", async () => {
    const calls = await answers(
      { har: "har/shop.har" },
      "GET",
      "https://shop.test/api/cart",
    );
    assert.equal(calls[0]![0], "fulfill");
    const options = calls[0]![1] as {
      status: number;
      headers: Record<string, string>;
      body: Buffer;
    };
    assert.equal(options.status, 200);
    assert.deepEqual(options.headers, { "content-type": "application/json" });
    assert.equal(String(options.body), '{"items":2}');
  });

  test("blocks a request that is not in the file, or sends it on with notFound continue", async () => {
    const url = "https://js.stripe.test/v3";
    assert.deepEqual(await answers({ har: "har/shop.har" }, "GET", url), [
      ["abort"],
    ]);
    assert.deepEqual(
      await answers({ har: "har/shop.har", notFound: "continue" }, "GET", url),
      [["fallback"]],
    );
  });

  test("fails the setup when the file is missing or not a HAR file", async () => {
    const dir = harProject();
    const setUp = (har: string) =>
      networkFixture(fileWith({ har }, {}, dir)).setup!(
        { page: fakePage().page },
        async () => undefined,
      );
    await assert.rejects(
      setUp("har/x.har"),
      /^Error: mocks\.fixture\.json: options\.har: har\/x\.har isn't in the project$/,
    );
    await assert.rejects(
      setUp("har/notes.har"),
      /^Error: mocks\.fixture\.json: options\.har: har\/notes\.har isn't a HAR file$/,
    );
  });
});

describe("networkFixture in a check", () => {
  test("tells the check how many rules it applied", async () => {
    const heard: string[] = [];
    openFixtureCheck({
      line: () => undefined,
      rule: () => undefined,
      replay: () => undefined,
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

  test("tells the check how many requests the HAR file has, and what it did with each", async () => {
    const heard: string[] = [];
    openFixtureCheck({
      line: () => undefined,
      rule: () => undefined,
      replay: (request, outcome) =>
        heard.push(
          `${request.method} ${request.url} ${JSON.stringify(outcome)}`,
        ),
      summary: (text) => heard.push(text),
    });
    try {
      const { page, routes } = fakePage();
      await networkFixture(fileWith({ har: "har/shop.har" }, {}, harProject()))
        .setup!({ page }, async () => undefined);
      await routes[0]!.handler(
        fakeRoute("GET", "https://shop.test/api/cart").route,
      );
      await routes[0]!.handler(fakeRoute("GET", "https://x.test/").route);
    } finally {
      closeFixtureCheck();
    }
    assert.deepEqual(heard, [
      "1 request in the file",
      'GET https://shop.test/api/cart {"fromFile":true,"status":200}',
      'GET https://x.test/ {"fromFile":false,"blocked":true}',
    ]);
  });
});
