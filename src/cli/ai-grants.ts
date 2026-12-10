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

/** What the AI commands may use without asking */
export interface Grants {
  allowedOrigins: string[];
  secrets: string[];
}

/** What the flags of this command line grant */
export function flagGrants(values: CommandValues): Grants {
  return {
    allowedOrigins: unique((values["yes-origin"] ?? []).map(origin)),
    secrets: unique(values.secret ?? []),
  };
}

/**
 * Adds what the config grants (`ai.origins`, `ai.secrets`). A config that cannot be read or is not valid grants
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
  };
}
