import { z } from "zod";
import { BROWSER_NAMES } from "../../flows/core/browsers.js";
import type { RecorderEvent } from "../../recorder/normalise.js";
import type { SupportedBrowser } from "../../types/browser.js";

/** The `browsers` input of a tool that writes a step */
export const browsersInput = z
  .array(z.enum(BROWSER_NAMES as [SupportedBrowser, ...SupportedBrowser[]]))
  .optional()
  .describe(
    "Only for a step that must run in some browsers only: the browsers it runs in, the one this run is in " +
      "among them. Leave it out for every browser",
  );

/**
 * The browsers a step the agent writes is limited to: undefined for every browser (none given, or all of them, which
 * the step editor also saves as every browser), or why the list can't be used. The run's own browser must be in
 * it: the step is tried on this page before it is written
 */
export function stepBrowsers(
  browsers: readonly SupportedBrowser[] | undefined,
  current: SupportedBrowser,
): SupportedBrowser[] | undefined | { error: string } {
  if (!browsers?.length) return undefined;
  if (new Set(browsers).size !== browsers.length)
    return { error: "browsers lists a browser twice" };
  if (!browsers.includes(current))
    return {
      error: `browsers must include ${current}, the browser this run is in: the step is tried here before it is written`,
    };
  return BROWSER_NAMES.every((name) => browsers.includes(name))
    ? undefined
    : [...browsers];
}

/** The events with the step each writes limited to `browsers` */
export function limitedTo(
  events: RecorderEvent[],
  browsers: SupportedBrowser[] | undefined,
): RecorderEvent[] {
  if (!browsers) return events;
  return events.map((event) =>
    event.op === "remove" || event.step.kind === "custom"
      ? event
      : { ...event, step: { ...event.step, browsers: [...browsers] } },
  );
}
