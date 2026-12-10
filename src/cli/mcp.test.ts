import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCommandLine } from "./parse.js";
import { MCP_NEEDS, mcpCommand, mcpOptions } from "./mcp.js";
import { io } from "../testing/cli-io.js";

const options = (...argv: string[]) => mcpOptions(parseCommandLine(argv), {});

describe("samurai mcp", () => {
  it("reads the options generate uses, in the working directory", () => {
    assert.deepEqual(
      options(
        "--env",
        "staging",
        "--browser",
        "chrome",
        "--port",
        "9400",
        "--no-headless",
        "--yes-origin",
        "https://auth.example/login",
        "--secret",
        "PASSWORD",
        "--secret",
        "TOKEN",
        "--secret-field",
        "#api-key",
        "--timeout",
        "5000",
      ),
      {
        projectDir: process.cwd(),
        environment: "staging",
        timeout: 5000,
        browser: "chrome",
        port: 9400,
        headless: false,
        allowedOrigins: ["https://auth.example"],
        secrets: ["PASSWORD", "TOKEN"],
        secretFields: ["#api-key"],
      },
    );
    assert.deepEqual(options(), { projectDir: process.cwd() });
    assert.equal(
      mcpOptions(parseCommandLine([]), { SAMURAI_ENV: "dev" }).environment,
      "dev",
    );
  });

  it("refuses what makes no sense for a server", () => {
    assert.throws(
      () => options("tests"),
      /samurai mcp takes no arguments, got "tests"/,
    );
    assert.throws(
      () => options("--grep", "cart"),
      /--grep is not an option of samurai mcp/,
    );
    assert.throws(
      () => options("--browser", "firefox", "--browser", "chrome"),
      /--browser: samurai mcp opens one browser/,
    );
    assert.throws(
      () => options("--yes-origin", "nope"),
      /--yes-origin: "nope" is not a URL/,
    );
  });

  it("says in one line what to install when the optional packages are missing", async () => {
    const missing = Object.assign(new Error("Cannot find package"), {
      code: "ERR_MODULE_NOT_FOUND",
    });
    await assert.rejects(
      mcpCommand(parseCommandLine([]), io().target, {
        importMcp: () => Promise.reject(missing),
      }),
      { message: MCP_NEEDS },
    );
    assert.doesNotMatch(MCP_NEEDS, /\n/);
    assert.match(
      MCP_NEEDS,
      /npm install --save-dev @modelcontextprotocol\/sdk zod/,
    );
  });

  it("serves with the options and the package version, and writes nothing to stdout", async () => {
    const served: unknown[] = [];
    const out = io();
    const code = await mcpCommand(
      parseCommandLine(["--secret", "PASSWORD"]),
      out.target,
      {
        importMcp: async () =>
          ({
            serveMcp: async (...args: unknown[]) => void served.push(args),
          }) as never,
      },
    );
    assert.equal(code, 0);
    assert.equal(out.out(), "");
    const [[given, deps]] = served as [
      [{ secrets: string[] }, { version: string }],
    ];
    assert.deepEqual(given.secrets, ["PASSWORD"]);
    assert.match(deps.version, /^\d+\.\d+\.\d+/);
  });
});
