import type { McpOptions } from "../mcp/index.js";
import { flagGrants, withConfigGrants } from "./ai-grants.js";
import { parseRunnerFlags, parseRunOverrides } from "./args.js";
import type { ParsedCommandLine } from "./parse.js";
import type { Io } from "./io.js";
import { frameworkVersion } from "./version.js";

/** The MCP entry, loaded when `mcp` runs: it needs the optional packages `@modelcontextprotocol/sdk` and `zod` */
type McpEntry = typeof import("../mcp/index.js");

export interface McpCommandDeps {
  /** Imports the entry; a missing optional package fails it with ERR_MODULE_NOT_FOUND */
  importMcp?: () => Promise<McpEntry>;
}

/** What to install when the entry cannot load */
export const MCP_NEEDS =
  "samurai mcp needs the packages @modelcontextprotocol/sdk and zod; run: npm install --save-dev @modelcontextprotocol/sdk zod";

/** Flags of other commands that mean nothing to the server: refused, so a mistyped command line is noticed */
const NOT_FOR_MCP = [
  "workers",
  "retries",
  "shard",
  "grep",
  "group",
  "file",
  "json",
  "url",
  "model",
  "max-steps",
] as const;

/** The server's options from the command line; throws a usage error for a bad flag */
export function mcpOptions(
  { values, positionals }: ParsedCommandLine,
  env: Io["env"],
): McpOptions {
  if (positionals.length > 0)
    throw new Error(
      `samurai mcp takes no arguments, got "${positionals.join(" ")}"`,
    );
  const other = NOT_FOR_MCP.find((flag) => values[flag] !== undefined);
  if (other)
    throw new Error(
      `--${other} is not an option of samurai mcp (the client chooses the tests per call)`,
    );
  const flags = parseRunnerFlags(values);
  if (flags.browsers && flags.browsers.length > 1)
    throw new Error("--browser: samurai mcp opens one browser");
  const { allowedOrigins, secrets, secretSites } = flagGrants(values);
  return {
    projectDir: process.cwd(),
    ...parseRunOverrides(values, env),
    ...(flags.browsers && { browser: flags.browsers[0]! }),
    ...(flags.port !== undefined && { port: flags.port }),
    ...(flags.headless !== undefined && { headless: flags.headless }),
    ...(allowedOrigins.length > 0 && { allowedOrigins }),
    ...(secrets.length > 0 && { secrets }),
    ...(Object.keys(secretSites).length > 0 && { secretSites }),
    ...(values["secret-field"] && { secretFields: values["secret-field"] }),
  };
}

async function loadMcpEntry(
  importMcp: () => Promise<McpEntry> = () => import("../mcp/index.js"),
): Promise<McpEntry> {
  try {
    return await importMcp();
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_MODULE_NOT_FOUND")
      throw new Error(MCP_NEEDS);
    throw error;
  }
}

/**
 * `samurai mcp`: serves the project over MCP on stdin and stdout until the client goes away. Writes nothing to
 * stdout itself: that is the protocol's. Returns the exit code
 */
export async function mcpCommand(
  parsed: ParsedCommandLine,
  io: Io,
  deps: McpCommandDeps = {},
): Promise<number> {
  const options = mcpOptions(parsed, io.env);
  const mcp = await loadMcpEntry(deps.importMcp);
  const { allowedOrigins, secrets, secretSites } = await withConfigGrants(
    {
      allowedOrigins: options.allowedOrigins ?? [],
      secrets: options.secrets ?? [],
      secretSites: options.secretSites ?? {},
    },
    io.env,
  );
  const granted: McpOptions = {
    ...options,
    ...(allowedOrigins.length > 0 && { allowedOrigins }),
    ...(secrets.length > 0 && { secrets }),
    ...(Object.keys(secretSites).length > 0 && { secretSites }),
  };
  await mcp.serveMcp(granted, {
    version: frameworkVersion(),
    ...(io.signal && { signal: io.signal }),
  });
  return 0;
}
