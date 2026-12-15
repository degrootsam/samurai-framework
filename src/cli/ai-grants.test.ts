import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateAiConfig } from "../config/ai-options.js";
import { io } from "../testing/cli-io.js";
import { inProjectFolder } from "../testing/cli-project.js";
import { flagGrants, withConfigGrants } from "./ai-grants.js";
import { mcpCommand } from "./mcp.js";

const config = (ai: string) => ({
  "samurai.config.ts": `export default { ai: ${ai} };`,
});
const GRANTS = config(
  '{ secrets: ["PASSWORD"], origins: ["https://login.test/path"] }',
);

describe("what the AI commands may use", () => {
  it("is what the flags and the config name, together", () =>
    inProjectFolder(GRANTS, async () => {
      const flags = flagGrants({
        secret: ["PASSWORD", "TOKEN"],
        "yes-origin": ["https://cdn.test/x"],
      });
      assert.deepEqual(await withConfigGrants(flags, {}), {
        secrets: ["PASSWORD", "TOKEN"],
        allowedOrigins: ["https://cdn.test", "https://login.test"],
        secretSites: {},
      });
    }));

  it("ties a secret to the sites the flags and the config give it, as origins", () =>
    inProjectFolder(
      config(
        '{ secretSites: { CARD: ["https://pay.test/checkout"], PASSWORD: ["https://sso.test"] } }',
      ),
      async () => {
        const flags = flagGrants({
          "secret-site": ["CARD=https://pay2.test/x", "CARD=https://pay.test"],
        });
        assert.deepEqual(await withConfigGrants(flags, {}), {
          secrets: [],
          allowedOrigins: [],
          secretSites: {
            CARD: ["https://pay2.test", "https://pay.test"],
            PASSWORD: ["https://sso.test"],
          },
        });
      },
    ));

  it("refuses a --secret-site that is not a name and a site", () => {
    for (const raw of [
      "CARD",
      "card=https://a.test",
      "CARD=a.test",
      "=https://a.test",
    ])
      assert.throws(
        () => flagGrants({ "secret-site": [raw] }),
        /^Error: --secret-site: .* such as CARD=https:\/\/pay\.example/,
        raw,
      );
  });

  it("is only what the flags name without a config, or with a wrong one", async () => {
    const flags = { secrets: ["A"], allowedOrigins: [], secretSites: {} };
    for (const files of [{}, config('{ secrets: ["B"], origins: ["nope"] }')])
      await inProjectFolder(files, async () =>
        assert.deepEqual(await withConfigGrants(flags, {}), flags),
      );
  });

  it("reaches the MCP server, which writes nothing to stdout", () =>
    inProjectFolder(GRANTS, async () => {
      const served: unknown[] = [];
      const sink = io();
      await mcpCommand({ values: {}, positionals: [] }, sink.target, {
        importMcp: async () =>
          ({
            serveMcp: async (options: unknown) => void served.push(options),
          }) as never,
      });
      assert.deepEqual(served, [
        {
          projectDir: process.cwd(),
          secrets: ["PASSWORD"],
          allowedOrigins: ["https://login.test"],
        },
      ]);
      assert.equal(sink.out(), "");
    }));
});

describe("validateAiConfig", () => {
  it("takes names and sites", () => {
    validateAiConfig({});
    validateAiConfig({ ai: { secrets: ["A_1"], origins: ["http://a.test"] } });
    validateAiConfig({ ai: { secretSites: { A_1: ["https://a.test"] } } });
  });

  it("refuses anything else, and never shows what may be a secret’s value", () => {
    assert.throws(
      () => validateAiConfig({ ai: { secrets: ["hunter2"] } }),
      (error: Error) =>
        /^ai\.secrets must be a list of secret names/.test(error.message) &&
        !error.message.includes("hunter2"),
    );
    for (const origins of [["login.test"], ["file:///etc"], "x"])
      assert.throws(
        () => validateAiConfig({ ai: { origins: origins as string[] } }),
        /^Error: ai\.origins must be a list of sites/,
      );
    for (const secretSites of [
      { CARD: ["hunter2"] },
      { card: ["https://a.test"] },
      { CARD: "https://a.test" },
      ["https://a.test"],
    ])
      assert.throws(
        () => validateAiConfig({ ai: { secretSites: secretSites as never } }),
        (error: Error) =>
          /^ai\.secretSites must map secret names to lists of sites/.test(
            error.message,
          ) && !error.message.includes("hunter2"),
      );
  });
});
