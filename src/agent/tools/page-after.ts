import { PAGE_NOW } from "../prune-history.js";
import type { ToolContext } from "./context.js";

/** How long a page gets to react to an action before it is read again */
const SETTLE_MS = 250;

/**
 * What an action did to the page, as the end of its tool's answer: the lines that changed, or the whole page after
 * a move to another one. It saves the model the call that asks for it. Empty in a run that does not show pages
 * (`showPage`), and when the page cannot be read at this moment: the model then takes a snapshot itself.
 */
export async function pageAfter(context: ToolContext): Promise<string> {
  if (!context.showPage) return "";
  try {
    await context.page.waitForTimeout(SETTLE_MS);
    const change = await context.snapshots.change();
    if (change.kind === "none") return "\n\nNothing changed on the page yet.";
    if (change.kind === "page") return `${PAGE_NOW}${change.text}`;
    return `\n\nChanged on the page (- is gone, + is new or different; the rest is as it was, and its references still work):\n${change.text}`;
  } catch {
    return "";
  }
}
