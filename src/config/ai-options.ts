import type { SamuraiTestConfig } from "../types/config.js";

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isSite = (raw: string) => {
  const url = URL.parse(raw);
  return url?.protocol === "http:" || url?.protocol === "https:";
};

/** Checks the `ai.secrets` and `ai.origins` keys of a config. Throws an Error that names the key */
export function validateAiConfig(config: SamuraiTestConfig): void {
  const { secrets, origins } = config.ai ?? {};
  if (
    secrets !== undefined &&
    !(
      isList(secrets) && secrets.every((name) => /^[A-Z][A-Z0-9_]*$/.test(name))
    )
  )
    // The entries are not shown: a value written here by mistake must not reach a log
    throw new Error(
      'ai.secrets must be a list of secret names such as "PASSWORD", never their values',
    );
  if (origins !== undefined && !(isList(origins) && origins.every(isSite)))
    throw new Error(
      `ai.origins must be a list of sites such as "https://login.example", got ${JSON.stringify(origins)}`,
    );
}
