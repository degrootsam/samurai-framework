import type { BiDiConnector } from "../transport/bidi-connection.js";
import type { BeforeRequestSentParameters } from "../types/bidi-modules/network.js";

/** What a top-level navigation to a host that is not allowed does: blocked and reported, or only reported */
type NavigationMode = "stop" | "warn";

/** Which hosts the pages may open, read from the environment (see `navigationPolicy`) */
export interface NavigationPolicy {
  /** Lower-case host patterns: `example.com` is that host, `*.example.com` that host and every host under it */
  hosts: readonly string[];
  mode: NavigationMode;
  /** A file that gets one JSON line per navigation to a host that is not allowed */
  report?: string;
}

/** One navigation to a host that is not allowed, as the report file gets it */
export interface NavigationViolation {
  url: string;
  host: string;
  mode: NavigationMode;
  /** When it happened, as an ISO time */
  at: string;
}

/** Schemes that load nothing from a host: never checked */
const UNCHECKED_SCHEMES = new Set(["about:", "data:", "blob:", "file:"]);

/**
 * The navigation check the environment asks for, or undefined when it asks for none.
 * `SAMURAI_NAVIGATION_HOSTS` lists the allowed host patterns, comma-separated (unset or blank: no check);
 * `SAMURAI_NAVIGATION_MODE` is `stop` or `warn` (anything else: `warn`); `SAMURAI_NAVIGATION_REPORT` names the
 * report file.
 */
export function navigationPolicy(
  env: Readonly<Record<string, string | undefined>> = process.env,
): NavigationPolicy | undefined {
  const hosts = (env.SAMURAI_NAVIGATION_HOSTS ?? "")
    .split(",")
    .map(normalHostPattern)
    .filter((host) => host !== "");
  if (hosts.length === 0) return undefined;
  const mode = env.SAMURAI_NAVIGATION_MODE?.trim().toLowerCase();
  const report = env.SAMURAI_NAVIGATION_REPORT?.trim();
  return {
    hosts,
    mode: mode === "stop" ? "stop" : "warn",
    ...(report && { report }),
  };
}

/** A host pattern without its port, a trailing dot or upper case */
function normalHostPattern(entry: string): string {
  let host = entry.trim().toLowerCase();
  if (host.startsWith("[")) host = host.slice(0, host.indexOf("]") + 1);
  else host = host.split(":")[0] ?? "";
  return host.replace(/\.$/, "");
}

/** Whether `host` (lower case, no port) is one of the allowed `patterns` */
export function hostAllowed(
  host: string,
  patterns: readonly string[],
): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  return patterns.some((pattern) => {
    if (!pattern.startsWith("*.")) return name === pattern;
    const parent = pattern.slice(2);
    return name === parent || name.endsWith(`.${parent}`);
  });
}

/**
 * The host of `url` when the policy does not allow it, undefined when the navigation may go ahead (an allowed host,
 * or an `about:`, `data:`, `blob:` or `file:` URL). A URL that cannot be read counts as a host that is not allowed.
 */
export function forbiddenHost(
  url: string,
  policy: Pick<NavigationPolicy, "hosts">,
): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  if (UNCHECKED_SCHEMES.has(parsed.protocol)) return undefined;
  const host = parsed.hostname.toLowerCase();
  return hostAllowed(host, policy.hosts) ? undefined : host;
}

/** The message a test fails with when its navigation was stopped */
export const stoppedMessage = (url: string): string =>
  `Stopped: the test opened ${url}, which isn't a verified address.`;

/** Per connection: which held requests the navigation check fails itself, so a page's routes leave them alone */
const stoppers = new WeakMap<
  BiDiConnector,
  (params: BeforeRequestSentParameters) => boolean
>();

/** Registers the navigation check of a connection: `stops` says whether it fails a held request itself */
export function claimStoppedNavigations(
  connector: BiDiConnector,
  stops: (params: BeforeRequestSentParameters) => boolean,
): void {
  stoppers.set(connector, stops);
}

/** Whether the navigation check of `connector` fails this held request itself */
export function isStoppedNavigation(
  connector: BiDiConnector,
  params: BeforeRequestSentParameters,
): boolean {
  return stoppers.get(connector)?.(params) ?? false;
}
