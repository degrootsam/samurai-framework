import type { FixtureKind } from "./fixture-files.js";

/** What one phase of a check did, as the check saw it */
export interface PhaseActivity {
  /** The kind of an app-made fixture; absent for one written in code */
  kind?: FixtureKind;
  /** The `request` fixture's requests in the phase, as "POST /orders" */
  requests: string[];
  /** What an app-made fixture said its setup did ("2 rules applied") */
  reported?: string;
  /** A `network` fixture that replays a HAR file: its teardown has nothing to remove (board `FixtureHarGaps` 5) */
  har?: boolean;
}

/**
 * The few words a phase that passed did, between the phase and its time: an app-made fixture's own words for its
 * setup ("Logged in, check passed", "2 rules applied") and "Rules removed" for a `network` teardown with rules, else the requests
 * made ("POST /orders, POST /orders/4812/pay"). A setup that did nothing has none; a teardown says "Nothing to clean up".
 */
export function phaseSummary(
  phase: "setup" | "teardown",
  { kind, requests, reported, har }: PhaseActivity,
): string | undefined {
  if (phase === "setup" && kind !== undefined) return reported;
  if (phase === "teardown" && kind === "network" && !har)
    return "Rules removed";
  if (requests.length > 0) return requests.join(", ");
  return phase === "teardown" ? "Nothing to clean up" : undefined;
}
