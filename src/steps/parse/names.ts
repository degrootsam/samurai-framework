import ts from "typescript";
import { BUILT_IN_FIXTURES } from "../../flows/core/built-in-fixtures.js";
import type { FixtureOutputRef } from "../model.js";

/**
 * The names a test's steps may read besides `env`, `secrets` and `inputs`: the variables its `store` steps declare,
 * and the custom fixtures its callback destructures (by their own name, not a built-in, not a stored variable)
 */
export interface StepNames {
  variables: ReadonlySet<string>;
  fixtures: ReadonlySet<string>;
}

export const NO_NAMES: StepNames = {
  variables: new Set(),
  fixtures: new Set(),
};

/** The stored variables, and the custom fixtures among `destructured`: never a built-in, never a stored variable */
export function stepNames(
  variables: ReadonlySet<string>,
  destructured: readonly string[],
): StepNames {
  return {
    variables,
    fixtures: new Set(
      destructured.filter(
        (name) => !BUILT_IN_FIXTURES.has(name) && !variables.has(name),
      ),
    ),
  };
}

/** `order.id` or `order.address.city`, on a fixture the test destructures: plain names only */
export function readFixtureRef(
  node: ts.Expression,
  fixtures: ReadonlySet<string>,
): FixtureOutputRef | undefined {
  const keys: string[] = [];
  let current = node;
  while (ts.isPropertyAccessExpression(current)) {
    if (!ts.isIdentifier(current.name) || current.questionDotToken)
      return undefined;
    keys.unshift(current.name.text);
    current = current.expression;
  }
  return keys.length > 0 &&
    ts.isIdentifier(current) &&
    fixtures.has(current.text)
    ? { fixture: current.text, path: keys.join(".") }
    : undefined;
}
