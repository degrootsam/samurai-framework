import ts from "typescript";
import type { Modifier } from "../types/test.js";
import type { ParsedStep, ParsedTest, UnparsedTest } from "./model.js";
import { stringOf } from "./parse/literals.js";
import { readBrowserStep } from "./parse/browsers.js";
import { readStep } from "./parse/step.js";
import { storedNames } from "./parse/store.js";
import { stepNames, type StepNames } from "./parse/names.js";
import { readTestOptions, type TestOptionsRead } from "./test-options.js";

function parseStatement(
  source: string,
  statement: ts.Statement,
  sourceFile: ts.SourceFile,
  names: StepNames,
): ParsedStep {
  const start = statement.getStart(sourceFile);
  const end = statement.end;
  const comments = ts.getLeadingCommentRanges(source, statement.getFullStart());
  return {
    step: readStep(statement, names) ??
      readBrowserStep(statement, source, names) ?? {
        kind: "custom",
        code: source.slice(start, end),
      },
    start,
    end,
    anchor: comments?.[0]?.pos ?? start,
  };
}

/**
 * The steps of a test body; a value may use a variable that any `store` step of the body declares, or an output of a
 * fixture the callback destructures
 */
function parseBody(
  source: string,
  body: ts.Block,
  sourceFile: ts.SourceFile,
  callback: ts.ArrowFunction | ts.FunctionExpression,
): ParsedStep[] {
  const names = stepNames(
    storedNames(body.statements),
    destructuredNames(callback),
  );
  return body.statements.map((statement) =>
    parseStatement(source, statement, sourceFile, names),
  );
}

/** The fixtures the callback destructures under their own name (`{ order }`, not `{ order: o }`) */
function destructuredNames(
  callback: ts.ArrowFunction | ts.FunctionExpression,
): string[] {
  const pattern = callback.parameters[0]?.name;
  if (!pattern || !ts.isObjectBindingPattern(pattern)) return [];
  return pattern.elements.flatMap(({ propertyName, name, dotDotDotToken }) =>
    !propertyName && !dotDotDotToken && ts.isIdentifier(name)
      ? [name.text]
      : [],
  );
}

function callbackFixtures(
  callback: ts.ArrowFunction | ts.FunctionExpression,
  sourceFile: ts.SourceFile,
): ParsedTest["fixtures"] {
  const [first] = callback.parameters;
  if (!first) {
    const open = callback
      .getChildren(sourceFile)
      .find((child) => child.kind === ts.SyntaxKind.OpenParenToken);
    return open ? { names: [], at: open.end, shape: "none" } : undefined;
  }
  const pattern = first.name;
  if (!ts.isObjectBindingPattern(pattern)) return undefined;
  if (pattern.elements.some((element) => element.dotDotDotToken))
    return undefined;
  const last = pattern.elements[pattern.elements.length - 1];
  if (!last)
    return { names: [], at: pattern.getStart(sourceFile) + 1, shape: "empty" };
  return {
    names: pattern.elements.map(({ propertyName, name }) =>
      (propertyName ?? name).getText(sourceFile),
    ),
    at: last.end,
    shape: "list",
  };
}

function callbackBody(node: ts.Expression | undefined): ts.Block | undefined {
  return node &&
    (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
    ts.isBlock(node.body)
    ? node.body
    : undefined;
}

/**
 * `test(...)` or `describe(...)` with its modifier: `test.skip(...)` gives `{ name: "test", modifier: "skip" }`;
 * `test.describe(...)`, `describe.serial(...)` and `describe.parallel(...)` are `describe`
 */
function calleeOf(
  expression: ts.Expression,
): { name: string; modifier?: Modifier } | undefined {
  // `test.describe(…)` is `describe(…)`
  const base = (node: ts.Expression): string | undefined =>
    ts.isIdentifier(node)
      ? node.text
      : ts.isPropertyAccessExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "test" &&
          node.name.text === "describe"
        ? "describe"
        : undefined;
  const name = base(expression);
  if (name !== undefined) return { name };
  if (!ts.isPropertyAccessExpression(expression)) return undefined;
  const of = base(expression.expression);
  const key = expression.name.text;
  if (of === undefined) return undefined;
  if (["skip", "fixme", "only"].includes(key))
    return { name: of, modifier: key as Modifier };
  // A serial or parallel block is a describe block to the codec
  if (of === "describe" && (key === "serial" || key === "parallel"))
    return { name: of };
  return undefined;
}

/** A modifier and the `{ reason }` written with it */
interface Mark {
  modifier?: Modifier;
  reason?: string;
}

/**
 * The callback of `test(title, fn)` and `describe(title, fn)`, and of `(title, options, fn)` with what the
 * options say and where they sit. Undefined when the options object isn't one the codec can read
 */
function argumentsOf(
  node: ts.CallExpression,
  kind: "test" | "describe",
  modifier: Modifier | undefined,
):
  | {
      callback: ts.Expression | undefined;
      options?: TestOptionsRead;
      range?: { start: number; end: number };
    }
  | undefined {
  const [, second, third] = node.arguments;
  if (node.arguments.length < 3) return { callback: second };
  const options = readTestOptions(second!, kind, modifier);
  return (
    options && {
      callback: third,
      options,
      range: { start: second!.getStart(), end: second!.end },
    }
  );
}

/** What the runner applies to a test (see `modifierOf` in the runner): the innermost `skip` or `fixme` with its reason, else `only` */
function effectiveMark(own: Mark, describes: Mark[]): Mark {
  const chain = [own, ...[...describes].reverse()];
  const skip = chain.find(
    (m) => m.modifier === "skip" || m.modifier === "fixme",
  );
  if (skip)
    return {
      modifier: skip.modifier!,
      ...(skip.reason !== undefined && { reason: skip.reason }),
    };
  return chain.some((m) => m.modifier === "only") ? { modifier: "only" } : {};
}

/** The range of a whole test: its statement with the comments above it, or the call alone when it isn't a statement */
function wholeRange(call: ts.CallExpression): { start: number; end: number } {
  const statement = ts.isExpressionStatement(call.parent) ? call.parent : call;
  return { start: statement.getFullStart(), end: statement.end };
}

/** Whether the call is a statement directly inside a block, a module block or the file, so removing its range leaves valid code */
function isRemovable(call: ts.CallExpression): boolean {
  const statement = call.parent;
  if (!ts.isExpressionStatement(statement)) return false;
  const container = statement.parent;
  return (
    ts.isBlock(container) ||
    ts.isSourceFile(container) ||
    ts.isModuleBlock(container)
  );
}

/** A test or describe the codec can't read, with where its statement sits */
function unreadable(
  node: ts.CallExpression,
  kind: UnparsedTest["kind"],
  reason: UnparsedTest["reason"],
): UnparsedTest {
  return { kind, reason, ...wholeRange(node) };
}

/** `test.skip(condition, reason)` inside a body: it takes a condition where a test takes a title, so it is neither a test nor unparsed */
function isConditionForm(
  node: ts.CallExpression,
  callee: { modifier?: Modifier },
) {
  const [first] = node.arguments;
  return (
    (callee.modifier === "skip" || callee.modifier === "fixme") &&
    !(
      first &&
      (ts.isStringLiteral(first) ||
        ts.isNoSubstitutionTemplateLiteral(first) ||
        ts.isTemplateExpression(first))
    )
  );
}

/** The tests in a spec file, with their steps and where each statement sits, and the tests and describes it can't read */
export function parseSpecFile(source: string): {
  tests: ParsedTest[];
  unparsed: UnparsedTest[];
} {
  const sourceFile = ts.createSourceFile(
    "spec.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const tests: ParsedTest[] = [];
  const unparsed: UnparsedTest[] = [];

  const visit = (node: ts.Node, titles: string[], describes: Mark[]) => {
    const callee = ts.isCallExpression(node)
      ? calleeOf(node.expression)
      : undefined;
    if (
      ts.isCallExpression(node) &&
      callee &&
      (callee.name === "test" || callee.name === "describe") &&
      !(callee.name === "test" && isConditionForm(node, callee))
    ) {
      const kind = callee.name;
      const title = stringOf(node.arguments[0]);
      if (title === undefined) {
        unparsed.push(unreadable(node, kind, "dynamic-title"));
        return;
      }
      const args = argumentsOf(node, kind, callee.modifier);
      if (!args) {
        unparsed.push(unreadable(node, kind, "dynamic-options"));
        return;
      }
      const { callback, options = {}, range } = args;
      const { reason, inputs, outputs, annotations, use } = options;
      const body = callbackBody(callback);
      if (!body) {
        unparsed.push(unreadable(node, kind, "not-inline"));
        return;
      }
      const mark: Mark = {
        ...(callee.modifier && { modifier: callee.modifier }),
        ...(reason !== undefined && { reason }),
      };
      if (kind === "test") {
        const titlePath = [...titles, title];
        tests.push({
          titlePath,
          name: titlePath.join(" > "),
          steps: parseBody(
            source,
            body,
            sourceFile,
            callback as ts.ArrowFunction | ts.FunctionExpression,
          ),
          bodyStart: body.getStart(sourceFile) + 1,
          bodyEnd: body.end - 1,
          ...wholeRange(node),
          removable: isRemovable(node),
          fixtures: callbackFixtures(
            callback as ts.ArrowFunction | ts.FunctionExpression,
            sourceFile,
          ),
          ...effectiveMark(mark, describes),
          ...(inputs && { inputs }),
          ...(outputs && { outputs }),
          ...(annotations && { annotations }),
          ...(use && { use }),
          ...(range && { options: range }),
          titleEnd: node.arguments[0]!.end,
        });
        return;
      }
      ts.forEachChild(body, (child) =>
        visit(child, [...titles, title], [...describes, mark]),
      );
      return;
    }
    ts.forEachChild(node, (child) => visit(child, titles, describes));
  };
  visit(sourceFile, [], []);
  return { tests, unparsed };
}

/** The tests in a spec file, with their steps and where each statement sits */
export function parseSpec(source: string): ParsedTest[] {
  return parseSpecFile(source).tests;
}
