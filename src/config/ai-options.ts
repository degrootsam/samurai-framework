import type { SamuraiTestConfig } from "../types/config.js";

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isSite = (raw: string) => {
  const url = URL.parse(raw);
  return url?.protocol === "http:" || url?.protocol === "https:";
};

const SECRET_NAME = /^[A-Z][A-Z0-9_]*$/;

/** `{ NAME: [site, ...] }` */
const isSecretSites = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.entries(value).every(
    ([name, sites]) => SECRET_NAME.test(name) && isList(sites) && sites.every(isSite),
  );

/** Checks the `ai.secrets`, `ai.secretSites` and `ai.origins` keys of a config. Throws an Error that names the key */
export function validateAiConfig(config: SamuraiTestConfig): void {
  const { secrets, secretSites, origins } = config.ai ?? {};
  if (
    secrets !== undefined &&
    !(
      isList(secrets) && secrets.every((name) => SECRET_NAME.test(name))
    )
  )
    // The entries are not shown: a value written here by mistake must not reach a log
    throw new Error(
      'ai.secrets must be a list of secret names such as "PASSWORD", never their values',
    );
  if (secretSites !== undefined && !isSecretSites(secretSites))
    // The values are not shown either: a secret's value may have been written in place of a site
    throw new Error(
      'ai.secretSites must map secret names to lists of sites, such as { CARD: ["https://pay.example"] }',
    );
  if (origins !== undefined && !(isList(origins) && origins.every(isSite)))
    throw new Error(
      `ai.origins must be a list of sites such as "https://login.example", got ${JSON.stringify(origins)}`,
    );
}
