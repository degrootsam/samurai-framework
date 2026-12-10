import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { toJsonSchemaCompat } from "@modelcontextprotocol/sdk/server/zod-json-schema-compat.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { BrowserSession } from "./browser-session.js";
import { browserTools } from "./browser-tools.js";
import { GUIDE, INSTRUCTIONS, readGuide } from "./guide.js";
import type { McpOptions } from "./options.js";
import { runnerTools } from "./runner-tools.js";
import { runSamurai, type RunSamurai } from "../runner/samurai-process.js";
import { errorResult, type McpTool } from "./tool.js";

/** What a server needs from outside, replaced in tests */
export interface McpServerDeps {
  /** The version the server reports. @default "0.0.0" */
  version?: string;
  /** Runs `samurai list` and `samurai run` for the runner tools */
  runSamurai?: RunSamurai;
}

/** A server that is not connected yet, and how to stop it with its browser */
export interface SamuraiMcpServer {
  /** The MCP SDK's server: connect it to a transport */
  server: Server;
  /** Closes the browser, when one is open, and the server */
  close(): Promise<void>;
}

type JsonSchema = ReturnType<typeof toJsonSchemaCompat>;

/**
 * The SAMURAI MCP server: the runner tools, the browser tools and the guide resource. Tool calls run one after
 * another, in the order they came: they share one browser and one project.
 */
export function createMcpServer(
  options: McpOptions,
  deps: McpServerDeps = {},
): SamuraiMcpServer {
  const session = new BrowserSession(options);
  const tools: McpTool[] = [
    ...runnerTools({
      options,
      runSamurai: deps.runSamurai ?? runSamurai,
      busy: () =>
        session.isOpen
          ? "the browser of open_browser is open; call close_browser first (the tests start their own browser on the same port and profile)"
          : undefined,
    }),
    ...browserTools(session),
  ];
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const schemas = new Map<string, JsonSchema>();
  const schemaOf = (tool: McpTool): JsonSchema => {
    let schema = schemas.get(tool.name);
    if (!schema) {
      schema = toJsonSchemaCompat(tool.inputSchema as never, {
        pipeStrategy: "input",
      });
      schemas.set(tool.name, schema);
    }
    return schema;
  };

  const server = new Server(
    { name: "samurai", version: deps.version ?? "0.0.0" },
    {
      capabilities: { tools: {}, resources: {} },
      instructions: INSTRUCTIONS,
    },
  );

  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = queue.then(work, work);
    queue = turn.catch(() => undefined);
    return turn;
  };

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: schemaOf(tool) as { type: "object" },
      annotations: { readOnlyHint: tool.readOnly },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, (request, extra) => {
    const tool = byName.get(request.params.name);
    if (!tool)
      return errorResult(
        `there is no tool ${request.params.name}; the tools are ${[...byName.keys()].join(", ")}`,
      );
    return inOrder(() => tool.call(request.params.arguments, extra.signal));
  });
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [GUIDE],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, (request) => {
    if (request.params.uri !== GUIDE.uri)
      throw new Error(
        `there is no resource ${request.params.uri}; the one resource is ${GUIDE.uri}`,
      );
    return {
      contents: [
        { uri: GUIDE.uri, mimeType: GUIDE.mimeType, text: readGuide() },
      ],
    };
  });

  return {
    server,
    async close() {
      await session.close();
      await server.close();
    },
  };
}
