import { loadConfig } from "../project/index.js";
import type { CommandValues } from "./flags.js";
import type { Io } from "./io.js";

/** The origin of a `--yes-origin` value; a usage error when it is not a URL */
function origin(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    throw new Error(
      `--yes-origin: "${raw}" is not a URL such as https://shop.example`,
    );
  }
}

const unique = (list: string[]) => [...new Set(list)];

/** A `--secret-site` value, `NAME=https://site`; a usage error when it is not one */
function secretSite(raw: string): [string, string] {
  const at = raw.indexOf("=");
  const name = raw.slice(0, at);
  const site = URL.parse(raw.slice(at + 1));
  if (
    at < 1 ||
    !/^[A-Z][A-Z0-9_]*$/.test(name) ||
    (site?.protocol !== "http:" && site?.protocol !== "https:")
  )
    throw new Error(
      `--secret-site: "${raw}" is not a secret's name and a site, such as CARD=https://pay.example`,
    );
  return [name, site.origin];
}

/** Each secret's sites from both lists, without repeats */
function mergeSites(
  ...lists: Readonly<Record<string, readonly string[]>>[]
): Record<string, string[]> {
  const merged: Record<string, string[]> = {};
  for (const list of lists)
    for (const [name, sites] of Object.entries(list))
      merged[name] = unique([
        ...(merged[name] ?? []),
        ...sites.map((site) => new URL(site).origin),
      ]);
  return merged;
}

/** What the AI commands may use without asking */
export interface Grants {
  allowedOrigins: string[];
  secrets: string[];
  /** The sites each secret is typed on without asking; a secret not listed has the environment's base site */
  secretSites: Record<string, string[]>;
}

/** What the flags of this command line grant */
export function flagGrants(values: CommandValues): Grants {
  return {
    allowedOrigins: unique((values["yes-origin"] ?? []).map(origin)),
    secrets: unique(values.secret ?? []),
    secretSites: mergeSites(
      ...(values["secret-site"] ?? []).map((raw) => {
        const [name, site] = secretSite(raw);
        return { [name]: [site] };
      }),
    ),
  };
}

/**
 * Adds what the config grants (`ai.origins`, `ai.secrets`, `ai.secretSites`). A config that cannot be read or is not valid grants
 * nothing; what is wrong with it is reported when the run loads it.
 */
export async function withConfigGrants(
  grants: Grants,
  env: Io["env"],
): Promise<Grants> {
  const views = await loadConfig({ env, written: true }).catch(() => undefined);
  const ai = views?.error === undefined ? views?.written.ai : undefined;
  return {
    allowedOrigins: unique([
      ...grants.allowedOrigins,
      ...(ai?.origins ?? []).map((raw) => new URL(raw).origin),
    ]),
    secrets: unique([...grants.secrets, ...(ai?.secrets ?? [])]),
    secretSites: mergeSites(grants.secretSites, ai?.secretSites ?? {}),
  };
}
