import { readFileSync } from "node:fs";
import { PACKAGE_NAME } from "../project/index.js";

/** The skill for coding agents, shipped with the package */
const SKILL = new URL("../../skills/samurai-tests/SKILL.md", import.meta.url);

/** The packages `samurai mcp` needs next to the framework */
export const MCP_PACKAGES = {
  "@modelcontextprotocol/sdk": "^1.32.2",
  zod: "^4.6.7",
} as const;

/**
 * What `samurai init` writes for a coding agent: what the project is (`AGENTS.md`), the MCP server for Claude Code
 * (`.mcp.json`), and the skill where Claude Code and where the other agents look for one
 */
export function agentFiles(): Record<string, string> {
  const skill = readFileSync(SKILL, "utf8");
  return {
    "AGENTS.md": `# Browser tests

This project holds browser tests for SAMURAI (\`${PACKAGE_NAME}\`).

- Before writing a test, read \`node_modules/${PACKAGE_NAME}/AGENT-GUIDE.md\`.
- The tests are the \`*.spec.ts\` files below \`tests/\`. The environments and their addresses are in \`samurai.config.ts\`.
- Run one file with \`npx samurai run --file <spec>\`, and look at what there is with \`npx samurai list\`.
- Secrets are read as \`secrets.NAME\`. Never write a value into a file that is committed.
- A failing test may have found a bug: never remove or loosen a check to make it pass.

## This application

Say here what an agent has to know: how to start it, what it is for, which account to sign in with.
`,
    ".mcp.json":
      JSON.stringify(
        {
          mcpServers: { samurai: { command: "npx", args: ["samurai", "mcp"] } },
        },
        null,
        2,
      ) + "\n",
    ".claude/skills/samurai-tests/SKILL.md": skill,
    ".agents/skills/samurai-tests/SKILL.md": skill,
  };
}
