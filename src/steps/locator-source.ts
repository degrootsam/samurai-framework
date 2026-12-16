import ts from "typescript";
import type { LocatorSpec } from "./model.js";
import { readLocator } from "./parse/call.js";

/** Starts like locator code: a call, with or without `page.` in front */
const CODE = /^(page\.)?[A-Za-z]+\(/;

/**
 * Locator code as one expression, `page.` in front optional: `getByRole("button", { name: "Log out" })`,
 * `page.frameLocator("#login").getByText("Welcome")`. Undefined for anything else, such as a css or xpath selector.
 * @param text The code, as a fixture's `check: { locator }` or the recorder's Pick login check writes it
 */
export function locatorFromSource(text: string): LocatorSpec | undefined {
  const trimmed = text.trim();
  if (!CODE.test(trimmed)) return undefined;
  const code = trimmed.startsWith("page.") ? trimmed : `page.${trimmed}`;
  const file = ts.createSourceFile("locator.ts", code, ts.ScriptTarget.Latest);
  const [statement, ...rest] = file.statements;
  if (!statement || rest.length > 0 || !ts.isExpressionStatement(statement))
    return undefined;
  return readLocator(statement.expression);
}
