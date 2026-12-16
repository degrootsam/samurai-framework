import ts from "typescript";
import type { Step } from "./model.js";
import { readBrowserStep } from "./parse/browsers.js";
import { stringOf } from "./parse/literals.js";
import { readStep } from "./parse/step.js";
import { storedNames } from "./parse/store.js";
import { stepNames } from "./parse/names.js";
import { parseSpec } from "./parse.js";

/** One step of a test as the run detail numbers it: through `test.step` groups, from 1 */
export interface PlannedStep {
  number: number;
  step: Step;
  /** The lines of the spec its statement covers, from 1 */
  from: number;
  to: number;
  /** Its index in the test body, as the test editor numbers steps; absent inside a group */
  top?: number;
}

/** A `test.step(title, body)` of hand-written code: its statements are steps of their own */
export interface PlannedGroup {
  title: string;
  from: number;
  to: number;
  items: PlanItem[];
}

export type PlanItem = PlannedStep | PlannedGroup;

export interface StepPlan {
  items: PlanItem[];
  /** Every step, in order: `steps[n - 1]` is step `n` */
  steps: PlannedStep[];
  /** The lines of the test body */
  from: number;
  to: number;
}

export const isGroup = (item: PlanItem): item is PlannedGroup =>
  "items" in item;

/** The line of each offset, from 1 */
function lineOf(source: string): (offset: number) => number {
  const starts = [0];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1))
    starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid]! <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
}

/** `await test.step("title", async () => { … })`: the title and the body's statements, else undefined */
function groupOf(
  statement: ts.Statement,
): { title: string; statements: readonly ts.Statement[] } | undefined {
  if (
    !ts.isExpressionStatement(statement) ||
    !ts.isAwaitExpression(statement.expression)
  )
    return undefined;
  const call = statement.expression.expression;
  if (
    !ts.isCallExpression(call) ||
    !ts.isPropertyAccessExpression(call.expression) ||
    call.expression.name.text !== "step"
  )
    return undefined;
  const title = stringOf(call.arguments[0]);
  const body = call.arguments[1];
  if (
    title === undefined ||
    !body ||
    !(ts.isArrowFunction(body) || ts.isFunctionExpression(body)) ||
    !ts.isBlock(body.body)
  )
    return undefined;
  return { title, statements: body.body.statements };
}

/** Every statement of the source by where it starts */
function statementsByStart(
  sourceFile: ts.SourceFile,
): Map<number, ts.Statement> {
  const found = new Map<number, ts.Statement>();
  const visit = (node: ts.Node) => {
    if (ts.isStatement(node) && !ts.isBlock(node))
      found.set(node.getStart(sourceFile), node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/**
 * The steps of the test named `name` in `source`, numbered as the run detail shows them: the statements of its body,
 * and inside a `test.step` group the group's statements, the numbers running on through groups. Undefined when the
 * codec does not find the test.
 */
export function planSteps(source: string, name: string): StepPlan | undefined {
  const test = parseSpec(source).find((found) => found.name === name);
  if (!test) return undefined;
  const sourceFile = ts.createSourceFile(
    "spec.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const line = lineOf(source);
  const byStart = statementsByStart(sourceFile);
  const steps: PlannedStep[] = [];
  const add = (step: Step, from: number, to: number, top?: number) => {
    const planned: PlannedStep = {
      number: steps.length + 1,
      step,
      from: line(from),
      to: line(to),
      ...(top !== undefined && { top }),
    };
    steps.push(planned);
    return planned;
  };
  // The fixtures the callback destructures; a stored variable of the same name hides one
  const destructured = test.fixtures?.names ?? [];
  const inGroup = (
    statements: readonly ts.Statement[],
    variables: ReadonlySet<string>,
  ): PlanItem[] =>
    statements.map((statement) => {
      const start = statement.getStart(sourceFile);
      const group = groupOf(statement);
      if (group) return planGroup(group, start, statement.end, variables);
      const names = stepNames(variables, destructured);
      return add(
        readStep(statement, names) ??
          readBrowserStep(statement, source, names) ?? {
            kind: "custom",
            code: source.slice(start, statement.end),
          },
        start,
        statement.end,
      );
    });
  const planGroup = (
    group: NonNullable<ReturnType<typeof groupOf>>,
    start: number,
    end: number,
    variables: ReadonlySet<string>,
  ): PlannedGroup => ({
    title: group.title,
    from: line(start),
    to: line(end),
    items: inGroup(
      group.statements,
      new Set([...variables, ...storedNames(group.statements)]),
    ),
  });
  const bodyStatements = test.steps.map(({ start }) => byStart.get(start));
  const variables = storedNames(
    bodyStatements.filter((s): s is ts.Statement => s !== undefined),
  );
  const items = test.steps.map(({ step, start, end }, top): PlanItem => {
    const statement = byStart.get(start);
    const group =
      step.kind === "custom" && statement ? groupOf(statement) : undefined;
    return group
      ? planGroup(group, start, end, variables)
      : add(step, start, end, top);
  });
  return {
    items,
    steps,
    from: line(test.bodyStart),
    to: line(test.bodyEnd),
  };
}
