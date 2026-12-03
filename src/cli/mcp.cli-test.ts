import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const bin = path.resolve(import.meta.dirname, "../../bin/samurai.mjs");
// The child `samurai` runs the built framework, so the specs import that copy
const api = JSON.stringify(path.resolve("dist/api.js"));

const textOf = (result: unknown) =>
  (result as { content: { text: string }[] }).content[0]!.text;

describe("samurai mcp over stdio", () => {
  let client: Client;
  let stderr = "";

  before(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "samurai-mcp-"));
    writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
    writeFileSync(
      path.join(dir, "samurai.config.ts"),
      'export default { srcDir: "./specs", groups: [{ name: "smoke", tests: [{ file: "a.spec.ts", title: "adds" }] }] };',
    );
    mkdirSync(path.join(dir, "specs"));
    writeFileSync(
      path.join(dir, "specs/a.spec.ts"),
      `import { expect, test } from ${api};
console.log("a spec talks on stdout");
test("adds", async () => { expect(1 + 1).toBe(2); });
test("breaks", async () => { expect(1 + 1).toBe(3); });
test.skip("later", async () => {});`,
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bin, "mcp"],
      cwd: dir,
      stderr: "pipe",
      env: {
        ...(process.env as Record<string, string>),
        SAMURAI_LOG_LEVEL: "info",
      },
    });
    transport.stderr?.on("data", (chunk) => (stderr += String(chunk)));
    client = new Client({ name: "cli-test", version: "0" });
    await client.connect(transport);
  });

  after(() => client?.close());

  it("lists the tests, with a selection", async () => {
    const all = JSON.parse(
      textOf(await client.callTool({ name: "list_tests", arguments: {} })),
    ) as { tests: { name: string; id: string }[]; output: string[] };
    assert.deepEqual(
      all.tests.map((test) => test.name),
      ["adds", "breaks", "later"],
    );
    assert.deepEqual(all.output, ["a spec talks on stdout"]);
    const smoke = JSON.parse(
      textOf(
        await client.callTool({
          name: "list_tests",
          arguments: { group: "smoke" },
        }),
      ),
    ) as { tests: { name: string }[] };
    assert.deepEqual(
      smoke.tests.map((test) => test.name),
      ["adds"],
    );
  });

  it("runs the tests and answers each result; what a spec prints stays out of the protocol", async () => {
    const result = await client.callTool({
      name: "run_tests",
      arguments: { file: "specs/a.spec.ts" },
    });
    assert.equal(result.isError, undefined, textOf(result));
    const report = JSON.parse(textOf(result)) as {
      status: string;
      passed: number;
      failed: number;
      skipped: number;
      tests: { name: string; status: string; error?: { message: string } }[];
      output?: string[];
    };
    assert.equal(report.status, "failed");
    assert.deepEqual([report.passed, report.failed, report.skipped], [1, 1, 1]);
    const broken = report.tests.find((test) => test.name === "breaks")!;
    assert.equal(broken.status, "failed");
    assert.match(broken.error!.message, /3/);
    assert.ok(report.output?.includes("a spec talks on stdout"));
    // the server is still talking the protocol after a run that printed
    const { tools } = await client.listTools();
    assert.ok(tools.length > 0);
    assert.doesNotMatch(stderr, /SyntaxError|is not valid JSON/);
  });
});
