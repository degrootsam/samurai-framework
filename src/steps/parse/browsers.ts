import ts from "typescript";
import { BROWSER_NAMES } from "../../flows/core/browsers.js";
import type { SupportedBrowser } from "../../types/browser.js";
import type { Step } from "../model.js";
import { NO_NAMES, type StepNames } from "./names.js";
import { readStep } from "./step.js";

const isBrowserName = (node: ts.Node | undefined) =>
  !!node && ts.isIdentifier(node) && node.text === "browserName";

/** A string literal that names a browser the framework supports */
function browserOf(node: ts.Node): SupportedBrowser | undefined {
  if (!ts.isStringLiteral(node)) return undefined;
  return BROWSER_NAMES.find((name) => name === node.text);
}

/**
 * The browsers of `browserName === "chrome"` or `["chrome", "firefox"].includes(browserName)` (two or more distinct
 * browsers); undefined for any other condition
 */
function browsersOf(condition: ts.Expression): SupportedBrowser[] | undefined {
  if (ts.isBinaryExpression(condition)) {
    if (
      condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      !isBrowserName(condition.left)
    )
      return undefined;
    const one = browserOf(condition.right);
    return one && [one];
  }
  if (
    !ts.isCallExpression(condition) ||
    condition.arguments.length !== 1 ||
    !isBrowserName(condition.arguments[0]) ||
    !ts.isPropertyAccessExpression(condition.expression) ||
    condition.expression.name.text !== "includes" ||
    !ts.isArrayLiteralExpression(condition.expression.expression)
  )
    return undefined;
  const names = condition.expression.expression.elements.map(browserOf);
  if (
    names.length < 2 ||
    names.some((name) => name === undefined) ||
    new Set(names).size !== names.length
  )
    return undefined;
  return names as SupportedBrowser[];
}

/**
 * The step an `if` on `browserName` stands for: no `else`, and a block that holds one statement the codec reads and
 * nothing else (a comment in it would be lost when the step is written again). Undefined for any other statement
 */
export function readBrowserStep(
  statement: ts.Statement,
  source: string,
  names: StepNames = NO_NAMES,
): Step | undefined {
  if (
    !ts.isIfStatement(statement) ||
    statement.elseStatement ||
    !ts.isBlock(statement.thenStatement)
  )
    return undefined;
  const block = statement.thenStatement;
  const [inner, ...rest] = block.statements;
  if (!inner || rest.length > 0) return undefined;
  const inside = source.slice(block.getStart() + 1, block.end - 1);
  if (inside.trim() !== inner.getText()) return undefined;
  const browsers = browsersOf(statement.expression);
  const step = browsers && readStep(inner, names);
  // A `store` declares its variable for the steps after it: inside the block nothing after it could read it
  return step && step.kind !== "custom" && step.kind !== "store"
    ? { ...step, browsers }
    : undefined;
}
