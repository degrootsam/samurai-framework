import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** The kinds of fixture the app makes without code, each a `<name>.fixture.json` file */
const FIXTURE_KINDS = ["network", "auth"] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];

/** Kinds that are planned but that this version cannot run yet */
const LATER_KINDS = new Set(["api-seed"]);

/** One app-made fixture, as its file says */
export interface FixtureFile {
  kind: FixtureKind;
  name: string;
  label?: string;
  icon?: string;
  description?: string;
  /** The kind's options, before the run's environment changes any */
  options: Record<string, unknown>;
  /** Per environment, option values over `options`, key by key */
  environments: Record<string, Record<string, unknown>>;
  /** The environments the fixture is turned off in: a test that needs it is skipped there */
  off: string[];
  /** The file, absolute */
  file: string;
}

const FIXTURE_FILE_SUFFIX = ".fixture.json";
const NAME = /^[a-z][A-Za-z0-9]*$/;
const KEYS = new Set([
  "kind",
  "name",
  "label",
  "icon",
  "description",
  "scope",
  "options",
  "environments",
  "off",
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads and checks one fixture file; throws `<file>: what is wrong` */
export function parseFixtureFile(file: string, text: string): FixtureFile {
  const where = path.basename(file);
  const fail = (problem: string): never => {
    throw new Error(`${where}: ${problem}`);
  };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return fail(`is not valid JSON (${(error as Error).message})`);
  }
  if (!isObject(raw)) return fail("must hold a JSON object");
  for (const key of Object.keys(raw))
    if (!KEYS.has(key)) fail(`unknown key "${key}"`);
  const { kind, name, label, icon, description, scope } = raw;
  if (typeof kind !== "string") return fail('needs a "kind"');
  if (LATER_KINDS.has(kind))
    fail(`kind "${kind}" is not supported by this version of the framework`);
  if (!(FIXTURE_KINDS as readonly string[]).includes(kind))
    fail(`unknown kind "${kind}" (known: ${FIXTURE_KINDS.join(", ")})`);
  if (typeof name !== "string" || !NAME.test(name))
    return fail(`"name" must match ${NAME}`);
  if (where !== `${name}${FIXTURE_FILE_SUFFIX}`)
    fail(
      `the file must be named ${name}${FIXTURE_FILE_SUFFIX}, after its "name"`,
    );
  for (const [key, value] of Object.entries({ label, icon, description }))
    if (value !== undefined && typeof value !== "string")
      fail(`"${key}" must be a string`);
  if (scope !== undefined && scope !== "test")
    fail('"scope" can only be "test" for a fixture made in the app');
  const options = raw.options ?? {};
  if (!isObject(options)) return fail('"options" must be an object');
  const environments = raw.environments ?? {};
  if (!isObject(environments)) return fail('"environments" must be an object');
  for (const [env, values] of Object.entries(environments))
    if (!isObject(values)) fail(`"environments.${env}" must be an object`);
  const off = raw.off ?? [];
  if (!Array.isArray(off) || off.some((env) => typeof env !== "string"))
    return fail('"off" must be a list of environment names');
  return {
    kind: kind as FixtureKind,
    name,
    ...(label !== undefined && { label: label as string }),
    ...(icon !== undefined && { icon: icon as string }),
    ...(description !== undefined && { description: description as string }),
    options,
    environments: environments as FixtureFile["environments"],
    off: off as string[],
    file,
  };
}

/** Every `*.fixture.json` in `dir`, sorted by name; nothing when the folder does not exist */
export function readFixtureFiles(dir: string): FixtureFile[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((one) => one.endsWith(FIXTURE_FILE_SUFFIX));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return names.sort().map((one) => {
    const file = path.join(dir, one);
    return parseFixtureFile(file, readFileSync(file, "utf8"));
  });
}

/** The options of `fixture` in `environment`: the environment's values over the file's own, key by key */
export const optionsIn = (
  fixture: FixtureFile,
  environment: string,
): Record<string, unknown> => ({
  ...fixture.options,
  ...fixture.environments[environment],
});
