import ts from "typescript";
import type {
  ExpectedText,
  Expectation,
  PageExpectation,
  TextMatcher,
  TextValue,
} from "../model.js";
import { stringOf } from "./literals.js";
import { NO_NAMES, readFixtureRef, type StepNames } from "./names.js";

const TEXT_MATCHERS = ["toHaveText", "toContainText", "toHaveValue"] as const;

/** The matchers that take no argument: a call with options (`{ visible: false }`, `{ timeout }`) is custom */
const NO_ARGUMENT_MATCHERS = [
  "toBeVisible",
  "toBeHidden",
  "toBeEnabled",
  "toBeChecked",
  "toBeFocused",
  "toBeDisabled",
  "toBeEditable",
  "toBeAttached",
  "toBeInViewport",
  "toBeEmpty",
] as const;

/** The matchers that take one text or RegExp; only `TEXT_MATCHERS` can also save an output */
const TEXT_ARGUMENT_MATCHERS = [
  ...TEXT_MATCHERS,
  "toHaveId",
  "toHaveAccessibleName",
  "toHaveAccessibleDescription",
] as const;

/** A plain name that one of the test's `store` steps declares */
function variableOf(
  node: ts.Expression,
  variables: ReadonlySet<string>,
): string | undefined {
  return ts.isIdentifier(node) && variables.has(node.text)
    ? node.text
    : undefined;
}

/**
 * `env.NAME`, `secrets.NAME`, `inputs.NAME` (or `env["NAME"]` and so on), a stored variable, a fixture's output
 * (`order.id`) or a string literal
 */
export function readValue(
  node: ts.Expression | undefined,
  names: StepNames = NO_NAMES,
): TextValue | undefined {
  if (!node) return undefined;
  const literal = stringOf(node);
  if (literal !== undefined) return { kind: "literal", value: literal };
  const variable = variableOf(node, names.variables);
  if (variable !== undefined) return { kind: "variable", name: variable };
  const fixture = readFixtureRef(node, names.fixtures);
  if (fixture) return { kind: "fixture", ...fixture };
  let object: ts.Expression;
  let name: string | undefined;
  if (ts.isPropertyAccessExpression(node)) {
    object = node.expression;
    name = node.name.text;
  } else if (ts.isElementAccessExpression(node)) {
    object = node.expression;
    name = stringOf(node.argumentExpression);
  } else return undefined;
  if (name === undefined || !ts.isIdentifier(object)) return undefined;
  if (object.text === "env") return { kind: "env", name };
  if (object.text === "secrets") return { kind: "secret", name };
  if (object.text === "inputs") return { kind: "input", name };
  return undefined;
}

/** `/source/flags` */
export function readRegex(
  node: ts.Expression | undefined,
): { source: string; flags: string } | undefined {
  if (!node || !ts.isRegularExpressionLiteral(node)) return undefined;
  const end = node.text.lastIndexOf("/");
  return { source: node.text.slice(1, end), flags: node.text.slice(end + 1) };
}

export function readTextMatcher(
  node: ts.Expression | undefined,
): TextMatcher | undefined {
  if (!node) return undefined;
  const literal = stringOf(node);
  if (literal !== undefined) return literal;
  const regex = readRegex(node);
  return regex && { regex };
}

/** A text, a RegExp, a variable one of the test's `store` steps declares, or a fixture's output */
function readExpected(
  node: ts.Expression | undefined,
  names: StepNames,
): ExpectedText | undefined {
  if (!node) return undefined;
  const variable = variableOf(node, names.variables);
  if (variable !== undefined) return { variable };
  return readFixtureRef(node, names.fixtures) ?? readTextMatcher(node);
}

/** The matchers that take `{ output }` as their last argument */
export const OUTPUT_MATCHERS: readonly string[] = [
  ...TEXT_MATCHERS,
  "toHaveAttribute",
];

export function readExpectation(
  matcher: string,
  args: readonly ts.Expression[],
  names: StepNames = NO_NAMES,
): Expectation | undefined {
  if ((NO_ARGUMENT_MATCHERS as readonly string[]).includes(matcher))
    return args.length === 0
      ? { matcher: matcher as (typeof NO_ARGUMENT_MATCHERS)[number] }
      : undefined;
  if (matcher === "toHaveClass") {
    const expected = readTextMatcher(args[0]);
    return args.length === 1 && expected !== undefined
      ? { matcher, expected }
      : undefined;
  }
  if (matcher === "toHaveCSS") {
    const name = stringOf(args[0]);
    const expected = readTextMatcher(args[1]);
    return args.length === 2 && name !== undefined && expected !== undefined
      ? { matcher, name, expected }
      : undefined;
  }
  if (matcher === "toHaveCount") {
    const [count] = args;
    return args.length === 1 && count && ts.isNumericLiteral(count)
      ? { matcher, expected: Number(count.text) }
      : undefined;
  }
  if (matcher === "toHaveAttribute") {
    const name = stringOf(args[0]);
    const expected = readExpected(args[1], names);
    return args.length === 2 && name !== undefined && expected !== undefined
      ? { matcher, name, expected }
      : undefined;
  }
  if ((TEXT_ARGUMENT_MATCHERS as readonly string[]).includes(matcher)) {
    const expected = readExpected(args[0], names);
    return args.length === 1 && expected !== undefined
      ? {
          matcher: matcher as (typeof TEXT_ARGUMENT_MATCHERS)[number],
          expected,
        }
      : undefined;
  }
  return undefined;
}

export function readPageExpectation(
  matcher: string,
  args: readonly ts.Expression[],
  names: StepNames = NO_NAMES,
): PageExpectation | undefined {
  if (matcher !== "toHaveURL" && matcher !== "toHaveTitle") return undefined;
  const expected = readExpected(args[0], names);
  return args.length === 1 && expected !== undefined
    ? { matcher, expected }
    : undefined;
}
