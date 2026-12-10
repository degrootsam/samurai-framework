import type { z } from "zod";
import {
  invalidArguments,
  shortMessage,
  type ToolResult,
} from "../agent/tools/context.js";

/** A block of a tool's answer, as MCP carries it */
type McpContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/** What a tool call answers the client: a failure is a result too (`isError`), with a sentence the model can act on */
export interface McpCallResult {
  [key: string]: unknown;
  content: McpContent[];
  isError?: boolean;
}

/** A tool of the server: the client-facing description and schema, and `call` for one call */
export interface McpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType;
  /** What the client may tell the person about the tool: whether it only looks */
  readonly readOnly: boolean;
  /** Validates `args`, runs the tool and answers; never throws. `signal` aborts when the client cancels the call */
  call(args: unknown, signal: AbortSignal): Promise<McpCallResult>;
}

export const textResult = (text: string): McpCallResult => ({
  content: [{ type: "text", text }],
});

export const errorResult = (text: string): McpCallResult => ({
  content: [{ type: "text", text }],
  isError: true,
});

/**
 * The agent's tools speak to a model that writes the spec itself; here the client writes it. Their words for that
 * are put in the client's terms: the code a call stands for, and the tool names the client sees.
 */
export function forClient(text: string): string {
  return text
    .replaceAll(" Step written: ", " Spec code: ")
    .replaceAll("useSecret", "use_secret");
}

/** An agent tool's answer as an MCP result */
export function fromToolResult(result: ToolResult): McpCallResult {
  if (!result.ok) return errorResult(forClient(result.error));
  const text: McpContent = { type: "text", text: forClient(result.message) };
  if (!result.image) return { content: [text] };
  return {
    content: [
      text,
      {
        type: "image",
        data: result.image.data,
        mimeType: result.image.mediaType,
      },
    ],
  };
}

interface McpToolSpec<S extends z.ZodType> {
  name: string;
  description: string;
  inputSchema: S;
  readOnly?: boolean;
  execute(input: z.infer<S>, signal: AbortSignal): Promise<McpCallResult>;
}

/** A tool of the server's own. Validates and fails the way the agent's tools do: in a sentence */
export function defineMcpTool<S extends z.ZodType>(
  spec: McpToolSpec<S>,
): McpTool {
  return {
    name: spec.name,
    description: spec.description,
    inputSchema: spec.inputSchema,
    readOnly: spec.readOnly === true,
    async call(args, signal) {
      const parsed = spec.inputSchema.safeParse(args ?? {});
      if (!parsed.success)
        return errorResult(invalidArguments(spec.name, parsed.error));
      try {
        return await spec.execute(parsed.data, signal);
      } catch (error) {
        return errorResult(`${spec.name}(): ${shortMessage(error)}`);
      }
    },
  };
}
