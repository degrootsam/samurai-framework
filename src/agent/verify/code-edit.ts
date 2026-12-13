import ts from "typescript";
import { parseSpec } from "../../steps/parse.js";
import { applyEdit } from "../../steps/edit.js";
import { indentOf, splice } from "../../steps/text.js";

/** Code that is nothing: the step is taken out of the test */
const removes = (code: string) => code.trim() === "";

/** The spec with step `index` of a test written as `code`, which may be several statements, or without it when `code` is nothing */
export function replaceWithCode(
  source: string,
  test: number,
  index: number,
  code: string,
): string {
  if (removes(code)) return applyEdit(source, { op: "remove", test, index });
  const { start, end } = parseSpec(source)[test]!.steps[index]!;
  const indent = indentOf(source, start);
  const text = code.trim();
  // The lines of a template literal are its content: they stay as they are
  const indented = text.includes("`")
    ? text
    : text.replace(/\n(?=[^\n])/g, `\n${indent}`);
  return splice(source, start, end, indented);
}

const parse = (code: string) =>
  ts.createSourceFile("code.ts", code, ts.ScriptTarget.Latest, true);

/** The checks in the code, `expect(…)` with all that is called on it, whatever the whitespace */
export function checksIn(code: string): string[] {
  const found: string[] = [];
  const startsWithExpect = (node: ts.Expression): boolean =>
    ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)
      ? startsWithExpect(node.expression)
      : ts.isIdentifier(node) && node.text === "expect";
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && startsWithExpect(node)) {
      found.push(node.getText().replace(/\s+/g, " "));
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(code));
  return found;
}

/** The names read from an object such as `secrets`, as `secrets.NAME` or `secrets["NAME"]`; "*" for any other use */
function namesOf(code: string, object: string): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === object) {
      const { parent } = node;
      if (ts.isPropertyAccessExpression(parent) && parent.expression === node)
        names.add(parent.name.text);
      else if (
        ts.isElementAccessExpression(parent) &&
        parent.expression === node &&
        ts.isStringLiteralLike(parent.argumentExpression)
      )
        names.add(parent.argumentExpression.text);
      else names.add("*");
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(code));
  return names;
}

/** The most lines of code the agent may suggest: a person has to read them */
const MAX_LINES = 40;

/** What is wrong with code the agent suggests for step `index`, as a sentence for it; undefined when nothing is */
export function codeProblem(
  source: string,
  test: number,
  index: number,
  code: string,
  /** The secrets it may read besides those the step reads now */
  secrets: readonly string[],
): string | undefined {
  if (code.trim().split("\n").length > MAX_LINES)
    return `the code is longer than ${MAX_LINES} lines`;
  const before = parseSpec(source);
  const step = before[test]!.steps[index]!;
  const old = source.slice(step.start, step.end);
  if (code.trim() === old.trim()) return "that is the code the step has now";
  const next = replaceWithCode(source, test, index, code);
  const { diagnostics } = ts.transpileModule(next, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ESNext },
  });
  const error = diagnostics?.[0];
  if (error)
    return `the code does not parse: ${ts.flattenDiagnosticMessageText(error.messageText, " ")}`;
  // A check may have found a bug: it stays, word for word, and so a step with one is never taken out
  const left = checksIn(code);
  for (const check of checksIn(old)) {
    const at = left.indexOf(check);
    if (at < 0)
      return `the code no longer has this check, which is never changed: ${check}`;
    left.splice(at, 1);
  }
  // Statements of this step only: nothing that closes the test and goes on after it
  const after = parseSpec(next);
  const codes = (text: string, tests: typeof before) =>
    tests.map(({ name, steps }) => ({
      name,
      steps: steps.map(({ start, end }) => text.slice(start, end)),
    }));
  const [was, is] = [codes(source, before), codes(next, after)];
  const own = is[test];
  const more = (own?.steps.length ?? 0) - was[test]!.steps.length;
  if (!own || more < (removes(code) ? -1 : 0))
    return "the code has no statement";
  own.steps.splice(index, more + 1);
  was[test]!.steps.splice(index, 1);
  if (JSON.stringify(was) !== JSON.stringify(is))
    return "the code must be statements of this step and nothing else";
  const allowed = new Set([...secrets, ...namesOf(old, "secrets")]);
  for (const name of namesOf(code, "secrets"))
    if (!allowed.has(name))
      return "the code reads a secret that the step did not read";
  return undefined;
}
