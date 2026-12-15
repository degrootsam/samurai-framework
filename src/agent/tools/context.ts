import type { z } from "zod";
import type Page from "../../browser/page.js";
import { maskDeep } from "../../config/mask.js";
import type { Snapshotter } from "../snapshot.js";
import type Locator from "../../locator/locator.js";
import type { AgentEvent, LiveActedEvent } from "../types.js";
import type { OriginPolicy } from "./origins.js";
import type { Observation, RecorderEvent } from "../../recorder/normalise.js";
import type { SupportedBrowser } from "../../types/browser.js";

/** Secrets the agent may use: it knows the names; values are read here and go no further than the page */
interface SecretAccess {
  readonly allowed: readonly string[];
  /** The value of a secret in the run's environment; undefined when it has none */
  get(name: string): string | undefined;
  /** The sites (origins) the secret is typed on without asking; see `secretSites` */
  sites(name: string): readonly string[];
}

/** What the shared tools need from the run's record of what was done: a spec writer, or the planner's tally */
export interface ToolSink {
  /**
   * Takes note of one thing done on the page and returns the events it wrote (none when nothing is written).
   * `browsers` limits the step it writes to those browsers; such a step is never merged with the ones around it
   */
  observe(
    observation: Observation,
    browsers?: SupportedBrowser[],
  ): RecorderEvent[];
  /** Takes the last `count` steps back and returns how many went */
  undo(count: number): number;
  /** Steps in the run's record now, when it counts them (a spec writer does) */
  readonly count?: number;
}

/** What the tools tell the live view of a run that streams one */
export interface LiveHooks {
  /** Something is happening on the page: look at it more often for a moment */
  touch(): void;
  /** The element's box now (viewport CSS pixels), or null when it has none */
  boxOf(locator: Locator): Promise<LiveActedEvent["box"] | null>;
  /** The agent acted on `locator`; `before` is its box from before the action */
  acted(input: {
    locator: Locator;
    label: string;
    step?: number;
    before: LiveActedEvent["box"] | null;
  }): void;
}

/** What the tools of one run share */
export interface ToolContext {
  page: Page;
  /** The browser the page is in */
  browserName: SupportedBrowser;
  snapshots: Snapshotter;
  steps: ToolSink;
  origins: OriginPolicy;
  secrets: SecretAccess;
  /** The person's goal, in their words: a value written in it is theirs to type, even into a password field */
  goal?: string;
  /** The environment's variables, which are not secret: what `useVariable` types */
  variables?: Readonly<Record<string, string | number | boolean>>;
  /** The model takes images, so `screenshot` works */
  vision: boolean;
  /** Time (ms) an action or an assertion waits for the element, `ACTION_TIMEOUT` in a run */
  actionTimeout: number;
  /** Asks the person and waits for the answer */
  ask(question: string, options?: string[]): Promise<string>;
  /** Records the agent's closing summary; the loop ends after the call */
  finish(summary: string): void;
  emit(event: AgentEvent): void;
  /** Set when the run streams a live view */
  live?: LiveHooks;
  /** A secret was typed into a field the page shows in plain text: screenshots would show it */
  secretOnScreen: boolean;
  /** `act` and `navigate` answer with what changed on the page */
  showPage?: boolean;
  /**
   * What the person allowed `useSecret` in this run: a secret, the site and, for a plain field, the field; or a
   * secret's site they always allowed
   */
  allowedSecretUses?: Set<string>;
  /** `useSecret` may offer "always allow on this site" and then emits a `secretSite` event */
  rememberSecretSites?: boolean;
}

/** Time (ms) an action or an assertion of a run waits for the element */
export const ACTION_TIMEOUT = 5000;

/** Whether the run's environment has variables to type */
export const hasVariables = ({ variables }: ToolContext): boolean =>
  Object.keys(variables ?? {}).length > 0;

/** What a tool answers the model with. A failure is a result too: the model reads it and tries something else */
export type ToolResult =
  | {
      ok: true;
      message: string;
      /** For a vision model */
      image?: { mediaType: "image/png"; data: string };
    }
  | { ok: false; error: string };

/** A tool as the loop uses it: the model-facing description and schema, and `run` for one call */
export interface AgentTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType;
  /** Validates `args`, runs the tool and answers; never throws. Secret values are removed from the answer */
  run(args: unknown): Promise<ToolResult>;
}

interface ToolSpec<S extends z.ZodType, C extends ToolContext> {
  name: string;
  description: string;
  inputSchema: S;
  execute(input: z.infer<S>, context: C): Promise<ToolResult>;
}

/** What a tool answers a call whose arguments do not fit its schema: one sentence, not the validation library's dump */
export function invalidArguments(tool: string, error: z.ZodError): string {
  const problems = error.issues
    .map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`)
    .join("; ");
  return `${tool}(): invalid arguments (${problems})`;
}

/** The first lines of an error message: enough for the model, without a long call log */
export function shortMessage(error: unknown, max = 500): string {
  const text = (error instanceof Error ? error.message : String(error)).trim();
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const joined = lines.slice(0, 4).join(" ");
  return joined.length > max ? `${joined.slice(0, max)}…` : joined;
}

/** A tool bound to a run. Wraps `execute` so every tool validates, reports and fails the same way */
export function defineTool<
  S extends z.ZodType,
  C extends ToolContext = ToolContext,
>(spec: ToolSpec<S, C>) {
  return (context: C): AgentTool => ({
    name: spec.name,
    description: spec.description,
    inputSchema: spec.inputSchema,
    async run(args) {
      context.live?.touch();
      try {
        return await runChecked(spec, context, args);
      } finally {
        context.live?.touch();
      }
    },
  });
}

async function runChecked<S extends z.ZodType, C extends ToolContext>(
  spec: ToolSpec<S, C>,
  context: C,
  args: unknown,
): Promise<ToolResult> {
  context.emit({
    type: "tool-call",
    tool: spec.name,
    args: maskDeep(args),
  });
  const parsed = spec.inputSchema.safeParse(args);
  if (!parsed.success)
    return maskDeep({
      ok: false,
      error: invalidArguments(spec.name, parsed.error),
    });
  try {
    return maskDeep(await spec.execute(parsed.data, context));
  } catch (error) {
    return maskDeep({
      ok: false,
      error: `${spec.name}(): ${shortMessage(error)}`,
    });
  }
}
