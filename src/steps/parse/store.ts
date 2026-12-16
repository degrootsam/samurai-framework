import ts from "typescript";
import type { Pattern, Step, StoreSource, UrlTemplate } from "../model.js";
import { readFixtureRef, type StepNames } from "./names.js";
import { readLocator } from "./call.js";
import { readRegex } from "./expectation.js";
import { stringOf } from "./literals.js";
import { patternGroup } from "../pattern.js";

const unwrap = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;

/** `(read)?.match(/re/)?.[n]`: the read and the pattern, when `n` is the group the pattern keeps */
function withPattern(
  node: ts.Expression,
): { read: ts.Expression; pattern: Pattern } | undefined {
  if (
    !ts.isElementAccessExpression(node) ||
    !ts.isNumericLiteral(node.argumentExpression)
  )
    return undefined;
  const match = node.expression;
  if (
    !ts.isCallExpression(match) ||
    !ts.isPropertyAccessExpression(match.expression) ||
    match.expression.name.text !== "match" ||
    match.arguments.length !== 1
  )
    return undefined;
  const pattern = readRegex(match.arguments[0]);
  if (
    !pattern ||
    Number(node.argumentExpression.text) !== patternGroup(pattern)
  )
    return undefined;
  return { read: unwrap(match.expression.expression), pattern };
}

/** `x ?? ""`: the expression on the left, else undefined */
function withoutEmptyDefault(node: ts.Expression): ts.Expression | undefined {
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    stringOf(node.right) === ""
  )
    return unwrap(node.left);
  return undefined;
}

/** What `await page.url()`, `await locator.innerText()` and the like read; undefined for anything else */
function readSource(node: ts.Expression): StoreSource | undefined {
  if (!ts.isAwaitExpression(node)) return undefined;
  const call = node.expression;
  if (
    !ts.isCallExpression(call) ||
    !ts.isPropertyAccessExpression(call.expression)
  )
    return undefined;
  const { expression: target, name } = call.expression;
  const args = call.arguments;
  if (ts.isIdentifier(target) && target.text === "page") {
    if ((name.text === "url" || name.text === "title") && args.length === 0)
      return { from: name.text };
    return undefined;
  }
  const locator = readLocator(target);
  if (!locator) return undefined;
  if (name.text === "innerText" && args.length === 0)
    return { from: "text", locator };
  if (name.text === "inputValue" && args.length === 0)
    return { from: "value", locator };
  if (name.text === "getAttribute" && args.length === 1) {
    const attribute = stringOf(args[0]);
    return attribute ? { from: "attribute", locator, attribute } : undefined;
  }
  return undefined;
}

/**
 * `const name = await page.url();` / `await page.title()`, or `const name = (await locator.innerText()) ?? "";` with
 * `innerText`, `inputValue` or `getAttribute("name")`. The `?? ""` is optional on the read, as the page's reads
 * never give null; one `const` with one plain name only.
 */
export function readStore(statement: ts.Statement): Step | undefined {
  if (
    !ts.isVariableStatement(statement) ||
    !(statement.declarationList.flags & ts.NodeFlags.Const) ||
    statement.modifiers?.length
  )
    return undefined;
  const [declaration, ...more] = statement.declarationList.declarations;
  if (
    !declaration ||
    more.length > 0 ||
    !ts.isIdentifier(declaration.name) ||
    declaration.type ||
    !declaration.initializer
  )
    return undefined;
  const init = declaration.initializer;
  const defaulted = withoutEmptyDefault(init);
  const patterned = defaulted && withPattern(defaulted);
  const source = readSource(patterned?.read ?? defaulted ?? init);
  return (
    source && {
      kind: "store",
      name: declaration.name.text,
      source,
      ...(patterned && { pattern: patterned.pattern }),
    }
  );
}

/** The names the `store` steps among the statements declare, for the steps that use them */
export function storedNames(statements: readonly ts.Statement[]): Set<string> {
  const names = new Set<string>();
  for (const statement of statements) {
    const step = readStore(statement);
    if (step?.kind === "store") names.add(step.name);
  }
  return names;
}

/**
 * `` `text ${name} text` `` with only stored values, `env.NAME` and fixture outputs (`order.id`) in it, and at least
 * one of them; a template literal without any is a plain string
 */
export function readUrlTemplate(
  node: ts.Expression | undefined,
  names: StepNames,
): UrlTemplate | undefined {
  if (!node || !ts.isTemplateExpression(node)) return undefined;
  const parts: UrlTemplate["parts"] = [];
  if (node.head.text) parts.push(node.head.text);
  for (const span of node.templateSpans) {
    const { expression } = span;
    const fixture = readFixtureRef(expression, names.fixtures);
    if (ts.isIdentifier(expression) && names.variables.has(expression.text))
      parts.push({ variable: expression.text });
    else if (fixture) parts.push(fixture);
    else if (
      ts.isPropertyAccessExpression(expression) &&
      ts.isIdentifier(expression.expression) &&
      expression.expression.text === "env" &&
      ts.isIdentifier(expression.name)
    )
      parts.push({ env: expression.name.text });
    else return undefined;
    if (span.literal.text) parts.push(span.literal.text);
  }
  return { parts };
}
