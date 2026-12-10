import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { startOf } from "./browser-session.js";
import { OriginPolicy } from "../agent/tools/origins.js";
import { createMcpServer } from "./server.js";
import type { RunSamurai } from "../runner/samurai-process.js";

const calls: { args: string[]; cwd: string }[] = [];
let answer = { code: 0 as number | null, stdout: "[]", stderr: "" };
const fakeSamurai: RunSamurai = async (args, { cwd }) => {
  calls.push({ args, cwd });
  return answer;
};

async function connected(options = {}) {
  const mcp = createMcpServer(
    { projectDir: "/work/shop", environment: "staging", ...options },
    { version: "1.2.3", runSamurai: fakeSamurai },
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([
    mcp.server.connect(serverSide),
    client.connect(clientSide),
  ]);
  after(() => mcp.close());
  return client;
}

const textOf = (result: unknown) =>
  (result as { content: { text: string }[] }).content[0]!.text;

describe("the MCP server", () => {
  it("names itself, points to the guide and lists the tools with JSON schemas", async () => {
    const client = await connected();
    assert.deepEqual(client.getServerVersion(), {
      name: "samurai",
      version: "1.2.3",
    });
    assert.match(client.getInstructions()!, /samurai:\/\/agent-guide/);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name),
      [
        "list_tests",
        "run_tests",
        "open_browser",
        "snapshot",
        "act",
        "expect",
        "navigate",
        "screenshot",
        "use_secret",
        "close_browser",
      ],
    );
    assert.deepEqual(
      tools
        .filter((tool) => tool.annotations?.readOnlyHint)
        .map((tool) => tool.name),
      ["list_tests", "snapshot", "expect", "screenshot"],
    );
    const act = tools.find((tool) => tool.name === "act")!;
    assert.equal(act.inputSchema.type, "object");
    assert.deepEqual(act.inputSchema.required, ["kind", "target"]);
    assert.ok(!/written to the test/.test(act.description!));
  });

  it("serves AGENT-GUIDE.md as a resource", async () => {
    const client = await connected();
    const { resources } = await client.listResources();
    assert.deepEqual(
      resources.map((resource) => resource.uri),
      ["samurai://agent-guide"],
    );
    const { contents } = await client.readResource({
      uri: "samurai://agent-guide",
    });
    assert.match(
      (contents[0] as { text: string }).text,
      /^# SAMURAI for coding agents/,
    );
  });

  it("lists tests with samurai list --json in the project folder, with the server's environment", async () => {
    const client = await connected({ timeout: 9000 });
    calls.length = 0;
    answer = { code: 0, stdout: '[{"name":"a"}]\n', stderr: "" };
    const result = await client.callTool({
      name: "list_tests",
      arguments: {
        grep: "cart",
        file: ["a.spec.ts", "b.spec.ts"],
        group: "smoke",
      },
    });
    assert.deepEqual(JSON.parse(textOf(result)), { tests: [{ name: "a" }] });
    assert.deepEqual(calls, [
      {
        cwd: "/work/shop",
        args: [
          "list",
          "--json",
          "--env",
          "staging",
          "--timeout",
          "9000",
          "--grep",
          "cart",
          "--file",
          "a.spec.ts",
          "--file",
          "b.spec.ts",
          "--group",
          "smoke",
        ],
      },
    ]);
  });

  it("runs tests with samurai run --json and answers the report; a run that cannot start is an error with the reason", async () => {
    const client = await connected({ port: 9300, headless: true });
    calls.length = 0;
    answer = {
      code: 1,
      stdout: [
        JSON.stringify({
          type: "test-end",
          name: "a",
          file: "/work/shop/a.spec.ts",
          browser: "chrome",
          result: {
            status: "failed",
            message: "boom",
            type: "error",
            duration: 5,
          },
        }),
        JSON.stringify({
          type: "run-end",
          summary: { status: "failed", duration: 7 },
        }),
      ].join("\n"),
      stderr: "",
    };
    const result = await client.callTool({
      name: "run_tests",
      arguments: { file: "a.spec.ts", browser: "chrome" },
    });
    assert.equal(result.isError, undefined);
    const report = JSON.parse(textOf(result));
    assert.equal(report.status, "failed");
    assert.deepEqual(report.tests[0].error, { message: "boom", type: "error" });
    assert.deepEqual(calls[0]!.args, [
      "run",
      "--json",
      "--env",
      "staging",
      "--port",
      "9300",
      "--headless",
      "--browser",
      "chrome",
      "--file",
      "a.spec.ts",
    ]);

    answer = {
      code: 2,
      stdout: "",
      stderr: 'noise\nUnknown environment "x"\n',
    };
    const failed = await client.callTool({ name: "run_tests", arguments: {} });
    assert.equal(failed.isError, true);
    assert.equal(
      textOf(failed),
      'run_tests(): samurai run ended with code 2: noise\nUnknown environment "x"',
    );
  });

  it("answers a wrong call, an unknown tool and a browser tool without a browser in a sentence", async () => {
    const client = await connected();
    const wrong = await client.callTool({
      name: "run_tests",
      arguments: { browser: "safari" },
    });
    assert.equal(wrong.isError, true);
    assert.match(
      textOf(wrong),
      /^run_tests\(\): invalid arguments \(browser: /,
    );

    const unknown = await client.callTool({ name: "finish", arguments: {} });
    assert.equal(unknown.isError, true);
    assert.match(
      textOf(unknown),
      /there is no tool finish; the tools are list_tests, /,
    );

    const snapshot = await client.callTool({ name: "snapshot", arguments: {} });
    assert.equal(snapshot.isError, true);
    assert.equal(
      textOf(snapshot),
      "snapshot(): no browser is open: call open_browser first",
    );
    const closed = await client.callTool({
      name: "close_browser",
      arguments: {},
    });
    assert.equal(textOf(closed), "No browser was open.");
  });
});

describe("where open_browser starts", () => {
  const origins = new OriginPolicy(["https://shop.example"]);

  it("is the base URL, or a path on it, or a whole URL on an allowed site", () => {
    assert.equal(
      startOf(undefined, "https://shop.example/app", origins)!.href,
      "https://shop.example/app",
    );
    assert.equal(
      startOf("/login", "https://shop.example/app", origins)!.href,
      "https://shop.example/login",
    );
    assert.equal(startOf(undefined, undefined, origins), undefined);
  });

  it("refuses another site and says how to allow it, since no one is there to ask", () => {
    assert.throws(
      () => startOf("https://evil.example/", "https://shop.example", origins),
      /https:\/\/evil\.example is not an allowed site \(allowed: https:\/\/shop\.example\)\. No one can allow a new site during an MCP session: start samurai mcp with --yes-origin <origin>/,
    );
    assert.throws(
      () => startOf("file:///etc/passwd", "https://shop.example", origins),
      /only http and https pages can be opened, not file:/,
    );
    assert.throws(
      () => startOf("/login", undefined, new OriginPolicy([])),
      /"\/login" is not a URL \(the environment has no baseURL, so give a whole one\)/,
    );
  });
});
