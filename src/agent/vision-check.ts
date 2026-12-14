import { assertModelObject, type AgentModel } from "./model.js";
import { modelRefusal, type ModelRefusal } from "./refusal.js";
import type { AiModule } from "./sdk-tools.js";

/** A 200 x 64 PNG with one word on it, black on white */
const PICTURE =
  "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";
const WORD = "MAPLE";

/** Statuses with which a provider says it cannot read the request: here, a model that takes no images */
const REFUSED = new Set([400, 415, 422]);

export interface CheckVisionOptions {
  /** The model, as an object from an AI SDK provider package. A string is refused */
  model: AgentModel;
  signal?: AbortSignal;
}

/**
 * Whether the model takes pictures: `sees`, `blind` (it answered without the word, or its provider refused the
 * picture) or `unreachable` (the check could not run: offline, a bad key, a limit). `refusal` when a gateway in front
 * of the model said no
 */
export type VisionCheck =
  | { result: "sees" }
  | { result: "blind" | "unreachable"; error?: string; refusal?: ModelRefusal };

/**
 * Asks the model what one word on a small picture says, to tell whether it takes pictures before the agent's
 * `screenshot` tool is turned on. One short request; nothing of the person's page is sent. Needs the optional package
 * `ai`. Never rejects for what the model or its provider does.
 */
export async function checkVision(
  { model, signal }: CheckVisionOptions,
  deps: { importAi?: () => Promise<AiModule> } = {},
): Promise<VisionCheck> {
  assertModelObject(model);
  const ai = await (deps.importAi ?? (() => import("ai")))();
  try {
    const { text } = await ai.generateText({
      model,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "file",
              data: Buffer.from(PICTURE, "base64"),
              mediaType: "image/png",
            },
            {
              type: "text",
              text: "Which word is written in this picture? Answer with the word only.",
            },
          ],
        },
      ],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      ...(signal && { abortSignal: signal }),
    });
    return text.toUpperCase().includes(WORD)
      ? { result: "sees" }
      : { result: "blind" };
  } catch (error) {
    signal?.throwIfAborted();
    const refusal = modelRefusal(error);
    const message = error instanceof Error ? error.message : String(error);
    return {
      result:
        !refusal && REFUSED.has(statusOf(error) ?? 0) ? "blind" : "unreachable",
      error: message,
      ...(refusal && { refusal }),
    };
  }
}

/** The HTTP status of a provider's error, also when it is wrapped (a retry, a cause) */
function statusOf(error: unknown): number | undefined {
  for (let e: unknown = error, depth = 0; e && depth < 5; depth++) {
    const found = e as {
      statusCode?: unknown;
      lastError?: unknown;
      cause?: unknown;
    };
    if (typeof found.statusCode === "number") return found.statusCode;
    e = found.lastError ?? found.cause;
  }
  return undefined;
}

/** One word, and room for a model that thinks first */
const MAX_OUTPUT_TOKENS = 2000;
