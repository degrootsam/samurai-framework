import type { StoreSource } from "../../../steps/model.js";
import { keptByPattern, storedNameProblem } from "../../../steps/variables.js";
import { maskSecrets } from "./pick.js";
import type { ActionReply } from "../protocol.js";
import type { ActionContext, Of } from "../types.js";
import { fail, PAUSED } from "./reply.js";

const STORE_FROM: readonly StoreSource["from"][] = [
  "text",
  "value",
  "attribute",
  "url",
  "title",
];

/**
 * Turns the Store a value panel's choice into a `store` step: what it reads of the element that was picked (its
 * text, value or an attribute), or the page's URL or title. Refuses a name the step can't take and a pattern that
 * isn't valid; the panel shows what the pattern matches before.
 */
export async function storeAction(
  ctx: ActionContext,
  message: Of<"store">,
): Promise<ActionReply> {
  if (ctx.isPaused()) return fail(PAUSED);
  const pick = ctx.pick();
  if (!pick || pick.id !== message.id) return fail("Pick the element again");
  const name = String(message.name ?? "").trim();
  const problem = storedNameProblem(name);
  if (problem) return fail(problem, "name");
  if (!STORE_FROM.includes(message.from)) return fail("Choose what to store");
  const attribute = String(message.attribute ?? "").trim();
  if (message.from === "attribute" && !attribute)
    return fail("Choose an attribute");
  const typed = String(message.pattern ?? "").trim();
  let pattern: RegExp | undefined;
  try {
    pattern = typed ? new RegExp(typed) : undefined;
  } catch {
    return fail("Not a valid pattern");
  }
  const source: StoreSource =
    message.from === "url" || message.from === "title"
      ? { from: message.from }
      : message.from === "attribute"
        ? { from: "attribute", locator: pick.locator, attribute }
        : { from: message.from, locator: pick.locator };
  const read = message.from === "text" ? pick.text : String(message.read ?? "");
  const kept =
    keptByPattern(read, pattern && { source: pattern.source, flags: "" }) ?? "";
  ctx.setPick(undefined);
  ctx.deps.stored?.(name, maskSecrets(ctx.secrets)(kept));
  ctx.deps.observe({
    type: "store",
    name,
    source,
    // The built pattern's source: a `/` comes out escaped, so the spec it is written into compiles
    ...(pattern && { pattern: { source: pattern.source, flags: "" } }),
  });
  return { ok: true };
}
