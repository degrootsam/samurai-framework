import ts from "typescript";
import {
  BROWSER_PERMISSIONS,
  isBrowserPermission,
  type BrowserPermission,
} from "../flows/core/permissions.js";
import type { ParsedTest, TestLocation, TestUse } from "./model.js";
import { keyOf, optionsObject, setKey, setOption } from "./options-object.js";
import { numberOf, stringOf } from "./parse/literals.js";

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
 * The `permissions` and `geolocation` of a test's own `use` option. Its other options are passed over (and kept when
 * it is written). Undefined when the object, or one of those two, isn't a literal the codec can read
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
    } else if (key === undefined) return undefined;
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
  key: "permissions" | "geolocation",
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
  },
  pick: (source: string, test: number) => ParsedTest,
): string {
  check(edit.permissions, edit.geolocation);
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
  return next;
}
