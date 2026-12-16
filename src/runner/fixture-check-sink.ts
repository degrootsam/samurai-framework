/*
 * What a fixture tells a check of it while it runs (`checkFixture`): lines of its log, what its network rules did and,
 * for an app-made fixture, what its setup did in a few words.
 * Outside a check nothing listens, and a fixture behaves exactly as in a run.
 */

/** What a `network` fixture's rule did with a request */
export type NetworkRuleAction = "fulfill" | "abort" | "delay";

/** What a `network` fixture that replays a HAR file did with a request: answered it from the file, or not */
export type HarOutcome =
  { fromFile: true; status: number } | { fromFile: false; blocked: boolean };

/** The request a HAR replay answered, as the check's log names it */
export interface ReplayedRequest {
  /** The browser's id, so the check does not log the request a second time */
  id: string;
  method: string;
  url: string;
}

/** Where a running check collects what its fixture tells */
interface CheckSink {
  line(text: string): void;
  rule(action: NetworkRuleAction): void;
  replay(request: ReplayedRequest, outcome: HarOutcome): void;
  summary(text: string): void;
}

/** The sink of the check that runs; one at a time, like the project a check runs in */
let current: CheckSink | undefined;

/** Starts collecting for one check; `closeFixtureCheck` stops it */
export function openFixtureCheck(sink: CheckSink): void {
  current = sink;
}

export function closeFixtureCheck(): void {
  current = undefined;
}

/** A line for the log of the check that runs, if one does: what the fixture did, in a few words */
export function reportFixture(text: string): void {
  current?.line(text);
}

/** A `network` fixture's rule answered a request; counted only while a check runs */
export function countNetworkRule(action: NetworkRuleAction): void {
  current?.rule(action);
}

/** A `network` fixture's HAR replay answered a request; logged and counted only while a check runs */
export function countHarRequest(
  request: ReplayedRequest,
  outcome: HarOutcome,
): void {
  current?.replay(request, outcome);
}

/** What an app-made fixture's setup did, for the check's setup summary ("2 rules applied"); the last one counts */
export function summarizeFixture(text: string): void {
  current?.summary(text);
}

/**
 * A URL as a check's log shows it: the path (with its query) when it is under `baseURL`, else the whole URL
 * @internal Exported for tests
 */
export function shortURL(url: string, baseURL: string | undefined): string {
  if (baseURL === undefined) return url;
  try {
    const base = new URL(baseURL);
    const target = new URL(url);
    const prefix = base.pathname.replace(/\/+$/, "");
    if (
      target.origin !== base.origin ||
      !(
        target.pathname === prefix ||
        target.pathname.startsWith(`${prefix}/`) ||
        prefix === ""
      )
    )
      return url;
    return `${target.pathname.slice(prefix.length) || "/"}${target.search}`;
  } catch {
    return url;
  }
}
