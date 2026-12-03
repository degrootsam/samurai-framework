import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { McpOptions } from "./options.js";
import { createMcpServer, type McpServerDeps } from "./server.js";

export type { McpOptions } from "./options.js";
export {
  createMcpServer,
  type McpServerDeps,
  type SamuraiMcpServer,
} from "./server.js";

/**
 * Serves SAMURAI over MCP on this process's stdin and stdout until the client goes away (stdin ends) or `signal`
 * aborts; then closes the browser, when one is open. Stdout carries only the protocol from here on: the framework
 * logs to stderr. Needs the optional packages `@modelcontextprotocol/sdk` and `zod`.
 */
export async function serveMcp(
  options: McpOptions,
  deps: McpServerDeps & { signal?: AbortSignal } = {},
): Promise<void> {
  const { server, close } = createMcpServer(options, deps);
  const transport = new StdioServerTransport();
  const gone = new Promise<void>((resolve) => {
    process.stdin.once("end", resolve);
    process.stdin.once("close", resolve);
    deps.signal?.addEventListener("abort", () => resolve(), { once: true });
    transport.onclose = resolve;
  });
  await server.connect(transport);
  if (deps.signal?.aborted) await close();
  else {
    await gone;
    await close();
  }
}
