import path from "node:path";
import type { FixtureFile } from "./fixture-files.js";

/** A value an `auth` fixture reads at setup: the environment's variable, or a secret (never written in the file) */
export type ValueRef = { variable: string } | { secret: string };

/** How an `auth` fixture tells that a session works: a page that must open without being sent elsewhere, or an element that must show (`locator`: locator code such as `getByRole("button", { name: "Log out" })`, or a css or xpath selector) */
export type AuthCheck = { url: string } | { locator: string };

/** The options of an `auth` fixture in one environment, checked */
export interface AuthOptions {
  method: "steps";
  /** The login test: its spec file, relative to the test folder, and its title. A fixture without one fails at setup */
  test?: { file: string; title: string };
  check?: AuthCheck;
  username?: ValueRef;
  password?: ValueRef;
  /** Restore the saved session instead of logging in for every test. @default true */
  reuseSession: boolean;
  /** How old a saved session may be before the fixture logs in again. @default 60 */
  maxAgeMinutes: number;
}

const KEYS = new Set([
  "method",
  "test",
  "check",
  "username",
  "password",
  "reuseSession",
  "maxAgeMinutes",
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isRef = (value: unknown): value is ValueRef =>
  isObject(value) &&
  Object.keys(value).length === 1 &&
  ((typeof value.variable === "string" && value.variable !== "") ||
    (typeof value.secret === "string" && value.secret !== ""));

/** The options of `fixture` (`options` as one environment's values make them), checked; throws `<file>: what is wrong` */
export function authOptions(
  fixture: FixtureFile,
  options: Record<string, unknown>,
): AuthOptions {
  const fail = (problem: string): never => {
    throw new Error(`${path.basename(fixture.file)}: ${problem}`);
  };
  for (const key of Object.keys(options))
    if (!KEYS.has(key)) fail(`options: unknown key "${key}"`);
  const { method = "steps", test, check, username, password } = options;
  if (method === "api")
    fail('options.method "api" is not supported yet: use "steps"');
  if (method !== "steps") fail('options.method must be "steps"');
  if (
    test !== undefined &&
    (!isObject(test) ||
      typeof test.file !== "string" ||
      test.file === "" ||
      typeof test.title !== "string" ||
      test.title === "")
  )
    fail(
      "options.test must name the login test: { file, title }, the file relative to the test folder",
    );
  if (
    check !== undefined &&
    !(
      isObject(check) &&
      Object.keys(check).length === 1 &&
      ((typeof check.url === "string" && check.url !== "") ||
        (typeof check.locator === "string" && check.locator !== ""))
    )
  )
    fail("options.check must be { url } or { locator }");
  for (const [key, value] of Object.entries({ username, password }))
    if (value !== undefined && !isRef(value))
      fail(`options.${key} must be { "variable": NAME } or { "secret": NAME }`);
  const reuseSession = options.reuseSession ?? true;
  if (typeof reuseSession !== "boolean")
    fail("options.reuseSession must be true or false");
  const maxAgeMinutes = options.maxAgeMinutes ?? 60;
  if (typeof maxAgeMinutes !== "number" || !(maxAgeMinutes > 0))
    fail("options.maxAgeMinutes must be a number of minutes above 0");
  return {
    method: "steps",
    ...(isObject(test) && {
      test: { file: test.file as string, title: test.title as string },
    }),
    ...(check !== undefined && { check: check as AuthCheck }),
    ...(username !== undefined && { username: username as ValueRef }),
    ...(password !== undefined && { password: password as ValueRef }),
    reuseSession: reuseSession as boolean,
    maxAgeMinutes: maxAgeMinutes as number,
  };
}

/** The value `ref` stands for: the environment's variable, or the secret (each throws when it has no value) */
export function resolveRef(
  ref: ValueRef,
  env: Readonly<Record<string, unknown>>,
  secrets: Readonly<Record<string, string>>,
): string {
  return "variable" in ref ? String(env[ref.variable]) : secrets[ref.secret]!;
}
