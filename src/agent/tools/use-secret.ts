import { z } from "zod";
import { registerSecret } from "../../config/mask.js";
import { writtenText } from "../recording.js";
import type { Located } from "../snapshot.js";
import { defineTool, type ToolContext } from "./context.js";

/** The answer that adds the page's site to the secret's own for the run (with `rememberSecretSites`) */
const ALWAYS = "always allow on this site";

/**
 * A secret goes by itself only into a field made for one (a password input, or one the caller marked) on a site
 * it belongs to. Anywhere else a page may have talked the model into it, so the person is asked, once for each
 * place. Returns why not, or undefined when it may be typed.
 */
async function refusal(
  context: ToolContext,
  name: string,
  located: Located,
): Promise<string | undefined> {
  const url = new URL(await context.page.url());
  const sites = context.secrets.sites(name);
  const uses = (context.allowedSecretUses ??= new Set());
  // A site the person always allowed in this run counts as the secret's own; the field rule still holds there
  const site = JSON.stringify(["site", name, url.origin]);
  const ownSite = sites.includes(url.origin) || uses.has(site);
  if (ownSite && located.secret) return undefined;
  const place = `${located.description} on ${url.origin}`;
  const use = JSON.stringify([
    name,
    url.origin,
    located.secret ? "" : located.spec,
  ]);
  if (uses.has(use)) return undefined;
  const why = [
    ...(located.secret ? [] : ["not a password field"]),
    ...(ownSite
      ? []
      : [
          sites.length > 0
            ? `not a site it belongs to (${sites.join(", ")})`
            : "not a site it belongs to (it has none)",
        ]),
  ].join(" and ");
  const remember = context.rememberSecretSites === true && !ownSite;
  const answer = (
    await context.ask(
      `The agent wants to type the secret ${name} into ${place}, which is ${why}. Allow it?`,
      remember ? [ALWAYS, "allow", "deny"] : ["allow", "deny"],
    )
  )
    .trim()
    .toLowerCase();
  if (remember && answer === ALWAYS) {
    uses.add(site);
    context.emit({ type: "secretSite", name, site: url.origin });
    return undefined;
  }
  if (answer !== "allow")
    return `the person did not allow the secret ${name} in ${place}`;
  uses.add(use);
  return undefined;
}

export const useSecret = defineTool({
  name: "useSecret",
  description:
    "Type a secret (a password, a token) into the field that has focus. You only ever see the secret's name: " +
    "the value is filled in locally and never shown to you. Click the field first. Only the listed secrets exist.",
  inputSchema: z.object({
    name: z.string().min(1).describe("The secret's name, for example PASSWORD"),
  }),
  async execute({ name }, context) {
    const { allowed } = context.secrets;
    if (!allowed.includes(name))
      return {
        ok: false,
        error: `useSecret(): the secret ${name} is not available to the agent${allowed.length > 0 ? `; available: ${allowed.join(", ")}` : " (none are)"}. Ask the person instead`,
      };
    const value = context.secrets.get(name);
    if (value === undefined || value === "")
      return {
        ok: false,
        error: `useSecret(): the secret ${name} has no value in this environment; ask the person to set it`,
      };
    const located = await context.snapshots.locateFocused();
    const refused = await refusal(context, name, located);
    if (refused) return { ok: false, error: `useSecret(): ${refused}` };
    registerSecret(name, value);
    await located.locator.fill(value, { timeout: context.actionTimeout });
    // Written as `secrets.NAME`, not the value
    const events = context.steps.observe({
      type: "insert",
      locator: located.spec,
      value: { kind: "secret", name },
    });
    context.live?.acted({
      locator: located.locator,
      label: `filled ${/"(.*)"$/.exec(located.description)?.[0] ?? located.description} with a secret`,
      ...(events.length > 0 &&
        context.steps.count !== undefined && { step: context.steps.count }),
      before: null,
    });
    if (!located.dotted) context.secretOnScreen = true;
    return {
      ok: true,
      message: `Filled ${located.description} with the secret ${name}.${writtenText(events)}`,
    };
  },
});
