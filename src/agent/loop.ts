import type { ToolSet } from "ai";
import { isAnthropic, withCacheBreakpoint } from "./cache-control.js";
import { MAX_OUTPUT_TOKENS, type AgentLimits } from "./limits.js";
import type { AgentModel } from "./model.js";
import { pruneStalePages } from "./prune-history.js";
import type { AiModule } from "./sdk-tools.js";
import type { AgentController } from "./session.js";

/** What the loop counts, shared with the run that reports it */
export interface RunTally {
  modelCalls: number;
  tokens: number;
  /** Tokens as the limit counts them: one read from the provider's cache is a tenth of one */
  counted: number;
  finished: boolean;
}

export interface LoopInput {
  ai: AiModule;
  model: AgentModel;
  system: string;
  prompt: string;
  /** The opening page dump, sent as its own part so it can be pruned once the page moves on */
  page?: string;
  tools: Record<string, unknown>;
  controller: AgentController;
  limits: AgentLimits;
  tally: RunTally;
}

export interface LoopOutcome {
  /** The model's last words when it ended without calling finish */
  text: string;
  /** The loop stopped because of a limit while the model still had work to do */
  limit?: "step-limit" | "token-limit";
}

/**
 * How much of pages the conversation has moved on from may stay in it (characters, about 8,000 tokens). Removing
 * them costs the model its earlier thinking and the provider's cache, so it is done now and then, not every call.
 */
export const STALE_PAGE_CHARS = 32_000;

/**
 * The AI SDK's tool loop with SAMURAI's guards: model calls and tokens are counted after every step (and a
 * `usage` event sent), a paused or taken-over run makes no new model call, and `finish` ends the loop. Time and
 * `stop` abort through the controller's signal.
 */
export async function runLoop(input: LoopInput): Promise<LoopOutcome> {
  const { ai, controller, limits, tally } = input;
  const result = await ai.generateText({
    model: input.model,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    system: isAnthropic(input.model)
      ? {
          role: "system" as const,
          content: input.system,
          providerOptions: {
            anthropic: { cacheControl: { type: "ephemeral" } },
          },
        }
      : input.system,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: input.prompt },
          ...(input.page === undefined
            ? []
            : [{ type: "text" as const, text: input.page }]),
        ],
      },
    ],
    tools: input.tools as ToolSet,
    abortSignal: controller.signal,
    stopWhen: [
      ai.isStepCount(limits.maxSteps),
      ai.hasToolCall("finish"),
      () => tally.counted >= limits.maxTokens,
    ],
    prepareStep: async ({ messages }) => {
      await controller.gate();
      const pruned = pruneStalePages(messages, {
        openingPage: input.page !== undefined,
        keepChars: STALE_PAGE_CHARS,
      });
      return {
        messages: isAnthropic(input.model)
          ? withCacheBreakpoint(pruned)
          : pruned,
      };
    },
    onStepFinish: (step) => {
      tally.modelCalls++;
      const inputTokens = step.usage.inputTokens ?? 0;
      const outputTokens = step.usage.outputTokens ?? 0;
      const total = step.usage.totalTokens ?? inputTokens + outputTokens;
      const cached = step.usage.inputTokenDetails?.cacheReadTokens;
      tally.tokens += total;
      tally.counted += total - Math.floor((cached ?? 0) * 0.9);
      if (step.text.trim() !== "")
        controller.emit({ type: "plan", text: step.text.trim() });
      controller.emit({
        type: "usage",
        inputTokens,
        outputTokens,
        totalTokens: total,
        ...(typeof cached === "number" ? { cachedInputTokens: cached } : {}),
      });
    },
  });
  const last = result.steps[result.steps.length - 1];
  const unfinished = last !== undefined && last.toolCalls.length > 0;
  if (tally.finished || !unfinished) return { text: result.text };
  return {
    text: result.text,
    limit: tally.counted >= limits.maxTokens ? "token-limit" : "step-limit",
  };
}
