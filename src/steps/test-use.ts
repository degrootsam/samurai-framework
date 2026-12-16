import ts from "typescript";
import {
  BROWSER_PERMISSIONS,
  isBrowserPermission,
  type BrowserPermission,
} from "../flows/core/permissions.js";
import type {
  FixtureOptionValues,
  ParsedTest,
  TestLocation,
  TestUse,
} from "./model.js";
import { keyOf, optionsObject, setKey, setOption } from "./options-object.js";
import { booleanOf, numberOf, stringOf } from "./parse/literals.js";

/** A fixture name the runner accepts (`config.fixtures`, fixture files) */
export const FIXTURE_NAME = /^[a-z][A-Za-z0-9]*$/;

/** `{ customer: true, audit: false }` of boolean literals; undefined for anything else */
function readFixtures(
  node: ts.Expression,
): Record<string, boolean> | undefined {
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const read: Record<string, boolean> = {};
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    const key = keyOf(property.name);
    const value = booleanOf(property.initializer);
    if (key === undefined || value === undefined) return undefined;
    read[key] = value;
  }
  return read;
}

/** The key of a fixture's option fixture in `use`: `orderOptions` for `order` */
const OPTIONS_KEY = /^([a-z][A-Za-z0-9]*)Options$/;

const literalOf = (
  node: ts.Expression,
): string | number | boolean | undefined =>
  stringOf(node) ?? numberOf(node) ?? booleanOf(node);

/** `{ items: 2, paid: true, address: { city: "Utrecht" } }` of literals and objects of them; undefined for anything else */
function readOptionValues(
  node: ts.Expression,
): FixtureOptionValues | undefined {
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const read: FixtureOptionValues = {};
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    const key = keyOf(property.name);
    const value = ts.isObjectLiteralExpression(property.initializer)
      ? readOptionValues(property.initializer)
      : literalOf(property.initializer);
    if (key === undefined || value === undefined) return undefined;
    read[key] = value;
  }
  return read;
}

/** `["geolocation", …]`; undefined for anything but the names of `BROWSER_PERMISSIONS` as string literals */
function readPermissions(node: ts.Expression): BrowserPermission[] | undefined {
  if (!ts.isArrayLiteralExpression(node)) return undefined;
  const names = node.elements.map(stringOf);
  return names.every(isBrowserPermission) ? names : undefined;
}

const LOCATION_KEYS = ["latitude", "longitude", "accuracy"] as const;

/** `{ latitude: 52.37, longitude: 4.9, accuracy?: 10 }` of number literals; undefined for anything else */
function readLocation(node: ts.Expression): TestLocation | undefined {
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const read: Partial<Record<(typeof LOCATION_KEYS)[number], number>> = {};
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    const key = keyOf(property.name);
    const value = numberOf(property.initializer);
    if (!LOCATION_KEYS.includes(key as never) || value === undefined)
      return undefined;
    read[key as (typeof LOCATION_KEYS)[number]] = value;
  }
  const { latitude, longitude, accuracy } = read;
  if (latitude === undefined || longitude === undefined) return undefined;
  return { latitude, longitude, ...(accuracy !== undefined && { accuracy }) };
}

/**
 * The `permissions`, `geolocation` and `fixtures` of a test's own `use` option. Its other options are passed over (and
 * kept when it is written). Undefined when the object, or one of those, isn't a literal the codec can read
 */
export function readUse(node: ts.Expression): TestUse | undefined {
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const use: TestUse = {};
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property)) return undefined;
    const key = keyOf(property.name);
    if (key === "permissions") {
      const permissions = readPermissions(property.initializer);
      if (!permissions) return undefined;
      if (permissions.length > 0) use.permissions = permissions;
    } else if (key === "geolocation") {
      const location = readLocation(property.initializer);
      if (!location) return undefined;
      use.geolocation = location;
    } else if (key === "fixtures") {
      const fixtures = readFixtures(property.initializer);
      if (!fixtures) return undefined;
      if (Object.keys(fixtures).length > 0) use.fixtures = fixtures;
    } else if (key === undefined) return undefined;
    else {
      const fixture = OPTIONS_KEY.exec(key)?.[1];
      const values = fixture && readOptionValues(property.initializer);
      if (fixture && values)
        use.fixtureOptions = { ...use.fixtureOptions, [fixture]: values };
    }
  }
  return use;
}

/** Throws for what the runtime's `use()` would refuse: a name it does not know or twice, a place off the globe */
function check(
  permissions?: readonly string[],
  location?: TestLocation | null,
) {
  const seen = new Set<string>();
  for (const name of permissions ?? []) {
    if (!isBrowserPermission(name))
      throw new Error(
        `applyEdit(): unknown permission ${JSON.stringify(name)}; use ${BROWSER_PERMISSIONS.join(", ")}`,
      );
    if (seen.has(name))
      throw new Error(`applyEdit(): permission "${name}" is listed twice`);
    seen.add(name);
  }
  if (!location) return;
  const { latitude, longitude, accuracy } = location;
  if (!(Math.abs(latitude) <= 90))
    throw new Error("applyEdit(): latitude must be between -90 and 90");
  if (!(Math.abs(longitude) <= 180))
    throw new Error("applyEdit(): longitude must be between -180 and 180");
  if (accuracy !== undefined && !(accuracy >= 0))
    throw new Error("applyEdit(): accuracy must be 0 or more");
}

const locationText = ({ latitude, longitude, accuracy }: TestLocation) =>
  `{ latitude: ${latitude}, longitude: ${longitude}${accuracy === undefined ? "" : `, accuracy: ${accuracy}`} }`;

/** Sets one key of the test's own `use` (`undefined` takes it out), and `use` itself goes when nothing is left in it */
function setUseKey(
  source: string,
  parsed: ParsedTest,
  key: string,
  text: string | undefined,
): string {
  const options = parsed.options && optionsObject(source, parsed.options);
  const use = options?.properties.find((property) => property.key === "use");
  if (!use?.object)
    return text === undefined
      ? source
      : setOption(source, parsed, "use", `{ ${key}: ${text} }`);
  return (
    setKey(source, use.object, key, text) ??
    setOption(source, parsed, "use", undefined)
  );
}

/**
 * Sets the `permissions` and the `geolocation` of the test's own `use` option: a given one replaces that one, one
 * left out stays. An empty list takes `permissions` out and `null` takes `geolocation` out; `use` goes when nothing is
 * left in it, and the options object when nothing else is. The rest stays byte for byte. Throws before writing for
 * what the runtime would refuse
 */
export function setTestUse(
  source: string,
  test: number,
  edit: {
    permissions?: BrowserPermission[];
    geolocation?: TestLocation | null;
    fixtures?: Record<string, boolean>;
    fixtureOptions?: Record<string, FixtureOptionValues | null>;
  },
  pick: (source: string, test: number) => ParsedTest,
): string {
  check(edit.permissions, edit.geolocation);
  for (const name of [
    ...Object.keys(edit.fixtures ?? {}),
    ...Object.keys(edit.fixtureOptions ?? {}),
  ])
    if (!FIXTURE_NAME.test(name))
      throw new Error(
        `applyEdit(): fixture name ${JSON.stringify(name)} must match ${FIXTURE_NAME}`,
      );
  let next = source;
  if (edit.permissions)
    next = setUseKey(
      next,
      pick(next, test),
      "permissions",
      edit.permissions.length > 0
        ? `[${edit.permissions.map((name) => JSON.stringify(name)).join(", ")}]`
        : undefined,
    );
  if (edit.geolocation !== undefined)
    next = setUseKey(
      next,
      pick(next, test),
      "geolocation",
      edit.geolocation === null ? undefined : locationText(edit.geolocation),
    );
  if (edit.fixtures !== undefined) {
    const entries = Object.entries(edit.fixtures);
    next = setUseKey(
      next,
      pick(next, test),
      "fixtures",
      entries.length > 0
        ? `{ ${entries.map(([name, on]) => `${name}: ${on}`).join(", ")} }`
        : undefined,
    );
  }
  for (const [name, values] of Object.entries(edit.fixtureOptions ?? {})) {
    const entries = Object.entries(values ?? {});
    next = setUseKey(
      next,
      pick(next, test),
      `${name}Options`,
      entries.length > 0 ? optionValuesText(entries) : undefined,
    );
  }
  return next;
}

/** `{ items: 2, paid: true }`, keys quoted where they are not identifiers, nested objects written the same way */
function optionValuesText(
  entries: [string, FixtureOptionValues[string]][],
): string {
  const keyText = (key: string) =>
    /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
  const valueText = (value: FixtureOptionValues[string]): string =>
    typeof value === "object"
      ? optionValuesText(Object.entries(value))
      : typeof value === "string"
        ? JSON.stringify(value)
        : String(value);
  return `{ ${entries.map(([key, value]) => `${keyText(key)}: ${valueText(value)}`).join(", ")} }`;
}
