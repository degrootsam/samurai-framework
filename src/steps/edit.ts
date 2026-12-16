import ts from "typescript";
import { IDENTIFIER, stepToSource } from "./emit.js";
import { fixturesUsed, storedNameProblem, variablesUsed } from "./variables.js";
import type { TestAnnotation } from "../types/test.js";
import type {
  FixtureOptionValues,
  ParsedTest,
  Step,
  TestInput,
  TestLocation,
} from "./model.js";
import type { BrowserPermission } from "../flows/core/permissions.js";
import { setTestUse } from "./test-use.js";
import { parseSpec } from "./parse.js";
import { OUTPUT_MATCHERS } from "./parse/expectation.js";
import { declareList } from "./test-options.js";
import { indentLines, indentOf, lineEnd, lineStart, splice } from "./text.js";
import { BROWSER_NAMES } from "../flows/core/browsers.js";
import { BUILT_IN_FIXTURES } from "../flows/core/built-in-fixtures.js";
import { OLD_PACKAGE_NAME, PACKAGE_NAME } from "../package-name.js";

const FRAMEWORK_NAMES = [PACKAGE_NAME, OLD_PACKAGE_NAME];

export type StepEdit =
  | { op: "replace"; test: number; index: number; step: Step }
  /** `index` may equal the number of steps, to append */
  | { op: "insert"; test: number; index: number; step: Step }
  | { op: "remove"; test: number; index: number }
  /** Moves a step so it ends up at position `to` */
  | { op: "move"; test: number; from: number; to: number }
  /**
   * Removes the whole test, with the comments and the blank line above it. For several tests, apply from the last index to the first.
   * It removes all leading trivia from the end of the previous statement, so comments above the test go with it: a
   * file-header comment when the test is the first statement, and a trailing `// comment` on the previous test's line.
   * Throws for a test that isn't `removable`
   */
  | { op: "remove-test"; test: number }
  /**
   * Sets the test's `inputs`, `outputs` and `annotations` in its options object: a given list replaces that list, one left out
   * stays. When both end up empty the options object goes, unless it holds a `reason`
   */
  | {
      op: "declare";
      test: number;
      inputs?: TestInput[];
      outputs?: string[];
      annotations?: TestAnnotation[];
    }
  /**
   * Sets the test's own `use.permissions`, `use.geolocation` and `use.fixtures` (`ParsedTest.use`): a given one
   * replaces that one, one left out stays. `permissions: []`, `geolocation: null` and `fixtures: {}` take them out, so
   * the project's options apply again
   */
  | {
      op: "use";
      test: number;
      permissions?: BrowserPermission[];
      geolocation?: TestLocation | null;
      fixtures?: Record<string, boolean>;
      /** `use.<name>Options` per fixture: values replace the object, `null` or `{}` takes it out */
      fixtureOptions?: Record<string, FixtureOptionValues | null>;
    };

function pickTest(source: string, test: number): ParsedTest {
  const found = parseSpec(source)[test];
  if (!found) throw new RangeError(`There is no test ${test} in this file`);
  return found;
}

function pickStep(parsed: ParsedTest, index: number) {
  const step = parsed.steps[index];
  if (!step) throw new RangeError(`Test "${parsed.name}" has no step ${index}`);
  return step;
}

/**
 * Inserts statement text so it becomes step `index`, copying the indentation of the steps around it. `reindent`
 * indents the code's later lines too: code the codec wrote, not text copied from the file, which keeps its own
 */
function insertCode(
  source: string,
  parsed: ParsedTest,
  index: number,
  text: string,
  reindent = false,
): string {
  const at = (indent: string) => (reindent ? indentLines(text, indent) : text);
  if (index < 0 || index > parsed.steps.length) {
    throw new RangeError(
      `Cannot insert at step ${index}: test "${parsed.name}" has ${parsed.steps.length}`,
    );
  }
  const before = parsed.steps[index];
  if (before) {
    // Goes above the step's own comments, which belong to it
    const from = lineStart(source, before.anchor);
    const indent = indentOf(source, before.start);
    return splice(source, from, from, `${indent}${at(indent)}\n`);
  }
  const last = parsed.steps[parsed.steps.length - 1];
  if (last) {
    const indent = indentOf(source, last.start);
    const next = lineEnd(source, last.end);
    // After the last statement's line, so a trailing comment stays with it
    if (next <= parsed.bodyEnd && source[next - 1] === "\n")
      return splice(source, next, next, `${indent}${at(indent)}\n`);
    return splice(source, last.end, last.end, `\n${indent}${at(indent)}`);
  }

  // Empty body: indent one level deeper than the line that closes it
  const closing = indentOf(source, parsed.bodyEnd);
  const rest = source.slice(parsed.bodyStart, parsed.bodyEnd);
  const tail = rest.includes("\n") ? "" : `\n${closing}`;
  return splice(
    source,
    parsed.bodyStart,
    parsed.bodyStart,
    `\n${closing}  ${at(`${closing}  `)}${tail}`,
  );
}

function removeStep(source: string, parsed: ParsedTest, index: number): string {
  const { anchor, end } = pickStep(parsed, index);
  return splice(source, lineStart(source, anchor), lineEnd(source, end), "");
}

const VALUE_FIXTURES = { env: "env", secret: "secrets", input: "inputs" };

/** The fixtures a step's statement reads */
function fixturesOf(step: Step): string[] {
  if (step.kind === "custom") return [];
  const names = step.browsers?.length ? ["browserName"] : [];
  if (step.kind === "saveOutput") return [...names, "outputs"];
  if (
    step.kind === "goto" &&
    typeof step.url !== "string" &&
    step.url.parts.some((part) => typeof part !== "string" && "env" in part)
  )
    names.push("env");
  if (
    step.kind === "fill" &&
    (step.value.kind === "env" ||
      step.value.kind === "secret" ||
      step.value.kind === "input")
  )
    names.push(VALUE_FIXTURES[step.value.kind]);
  for (const { fixture } of fixturesUsed(step))
    if (!names.includes(fixture)) names.push(fixture);
  return names;
}

/** Refuses a browser the framework does not support, or one listed twice */
function checkBrowsers(step: Step) {
  if (step.kind === "custom") return;
  if (step.kind === "store" && step.browsers?.length)
    throw new Error(
      "applyEdit(): a store step runs in every browser: the steps after it read its value",
    );
  const seen = new Set<string>();
  for (const name of step.browsers ?? []) {
    if (!(BROWSER_NAMES as readonly string[]).includes(name))
      throw new Error(
        `applyEdit(): unknown browser ${JSON.stringify(name)}; use ${BROWSER_NAMES.join(", ")}`,
      );
    if (seen.has(name))
      throw new Error(`applyEdit(): browser "${name}" is listed twice`);
    seen.add(name);
  }
}

/** The output a step saves, if any */
function outputOf(step: Step): string | undefined {
  if (step.kind === "saveOutput") return step.name;
  return step.kind === "fill" || step.kind === "expect"
    ? step.output
    : undefined;
}

/** Refuses a step that reads an input the test doesn't declare: the default has to be set first */
function checkInputs(parsed: ParsedTest, step: Step) {
  if (step.kind !== "fill" || step.value.kind !== "input") return;
  const { name } = step.value;
  if (!parsed.inputs?.some((input) => input.name === name))
    throw new Error(`applyEdit(): input "${name}" is not declared`);
}

/**
 * Refuses a `store` step whose name isn't a plain, free name, and a step that reads a variable no step of the test
 * stores: its statement would not read back as that step
 */
function checkVariables(parsed: ParsedTest, step: Step) {
  if (step.kind === "store") {
    if (storedNameProblem(step.name))
      throw new Error(
        `applyEdit(): "${step.name}" can’t be the name of a variable`,
      );
    return;
  }
  for (const name of variablesUsed(step))
    if (
      !parsed.steps.some(
        ({ step: other }) => other.kind === "store" && other.name === name,
      )
    )
      throw new Error(`applyEdit(): no step stores variable "${name}"`);
}

/**
 * Refuses a fixture output the statement could not read back as one: on a built-in fixture or a stored variable, a
 * key that isn't a plain name, or a test whose callback can't destructure the fixture
 */
function checkFixtureRefs(parsed: ParsedTest, step: Step) {
  for (const { fixture, path } of fixturesUsed(step)) {
    const ref = `${fixture}.${path}`;
    if (
      !IDENTIFIER.test(fixture) ||
      !path.split(".").every((key) => IDENTIFIER.test(key))
    )
      throw new Error(
        `applyEdit(): "${ref}" is not a fixture output a step can read`,
      );
    if (BUILT_IN_FIXTURES.has(fixture))
      throw new Error(
        `applyEdit(): "${fixture}" is a built-in fixture, not one with outputs`,
      );
    if (
      parsed.steps.some(
        ({ step: other }) => other.kind === "store" && other.name === fixture,
      )
    )
      throw new Error(
        `applyEdit(): "${fixture}" is the name of a stored variable`,
      );
    if (!parsed.fixtures)
      throw new Error(
        `applyEdit(): the test’s callback can’t take fixture "${fixture}"`,
      );
  }
}

/** Refuses an output the runtime can't save: from a negated check, or from a matcher that doesn't take one */
function checkOutput(step: Step) {
  if (step.kind !== "expect" || step.output === undefined) return;
  if (step.not)
    throw new Error("applyEdit(): output can’t be saved from a negated check");
  if (!OUTPUT_MATCHERS.includes(step.expectation.matcher))
    throw new Error(
      `applyEdit(): output can’t be saved from ${step.expectation.matcher}`,
    );
}

/** Adds the output a step saves to the test's `outputs`, when it isn't there yet */
function withOutput(source: string, parsed: ParsedTest, step: Step): string {
  const name = outputOf(step);
  const outputs = parsed.outputs ?? [];
  if (name === undefined || outputs.includes(name)) return source;
  return declareList(source, parsed, "outputs", [...outputs, name]);
}

/**
 * Puts a step's statement in at `[from, to)` of the body, then what it needs: its fixtures, its output and
 * the `generatedFile` import. Each goes before the last in the file, so the parsed offsets stay valid
 */
function withStep(
  source: string,
  parsed: ParsedTest,
  step: Step,
  place: (source: string, code: string) => string,
): string {
  checkInputs(parsed, step);
  checkOutput(step);
  checkVariables(parsed, step);
  checkFixtureRefs(parsed, step);
  checkBrowsers(step);
  const next = withOutput(
    withFixtures(place(source, stepToSource(step)), parsed, step),
    parsed,
    step,
  );
  // Last: the import shifts every offset
  return usesGeneratedFile(step) ? withGeneratedFileImport(next) : next;
}

/** Adds the fixtures the step reads to the test's parameters, when they aren't there yet */
function withFixtures(source: string, parsed: ParsedTest, step: Step): string {
  const { fixtures } = parsed;
  if (!fixtures) return source;
  const missing = fixturesOf(step).filter(
    (name) => !fixtures.names.includes(name),
  );
  if (missing.length === 0) return source;
  const list = missing.join(", ");
  const text =
    fixtures.shape === "list"
      ? `, ${list}`
      : fixtures.shape === "empty"
        ? ` ${list} `
        : `{ ${list} }`;
  return splice(source, fixtures.at, fixtures.at, text);
}

const usesGeneratedFile = (step: Step) =>
  (step.kind === "setInputFiles" || step.kind === "dropFiles") &&
  step.files.some((file) => "generate" in file);

/** Adds `generatedFile` to the framework import (or a new one) unless the file already imports it under its own name */
function withGeneratedFileImport(source: string): string {
  const file = ts.createSourceFile(
    "spec.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  let frameworkImport: ts.NamedImports | undefined;
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !FRAMEWORK_NAMES.includes(statement.moduleSpecifier.text)
    )
      continue;
    const named = statement.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    if (
      named.elements.some(
        (e) =>
          e.name.text === "generatedFile" &&
          (!e.propertyName || e.propertyName.text === e.name.text),
      )
    )
      return source;
    frameworkImport ??= named;
  }
  if (!frameworkImport || frameworkImport.elements.length === 0)
    return `import { generatedFile } from "${PACKAGE_NAME}";\n${source}`;
  const last = frameworkImport.elements[frameworkImport.elements.length - 1]!;
  return splice(source, last.end, last.end, ", generatedFile");
}

/**
 * Applies one edit and returns the new source. Only the touched statement changes, plus the test's parameters
 * when the step reads a fixture (`env`, `secrets`, `inputs`, `outputs`, or a custom one's output such as `order.id`)
 * they don't have yet, and its `outputs`
 * when the step saves one not declared yet: everything else, formatting and comments included, stays byte for
 * byte. A step that reads an undeclared input is refused: `declare` it, with its default, first.
 */
export function applyEdit(source: string, edit: StepEdit): string {
  const parsed = pickTest(source, edit.test);
  // A step the codec writes, not custom code kept as the person wrote it
  const wrote = "step" in edit && edit.step.kind !== "custom";
  switch (edit.op) {
    case "replace": {
      const { start, end } = pickStep(parsed, edit.index);
      return withStep(source, parsed, edit.step, (text, code) =>
        splice(
          text,
          start,
          end,
          wrote ? indentLines(code, indentOf(text, start)) : code,
        ),
      );
    }
    case "insert":
      return withStep(source, parsed, edit.step, (text, code) =>
        insertCode(text, parsed, edit.index, code, wrote),
      );
    case "declare": {
      let next = source;
      for (const key of ["inputs", "outputs", "annotations"] as const) {
        const list = edit[key];
        if (list)
          next = declareList(next, pickTest(next, edit.test), key, list);
      }
      return next;
    }
    case "use":
      return setTestUse(source, edit.test, edit, pickTest);
    case "remove":
      return removeStep(source, parsed, edit.index);
    case "remove-test":
      if (!parsed.removable)
        throw new Error(
          `Cannot remove test "${parsed.name}": it is not a statement of its own`,
        );
      return splice(source, parsed.start, parsed.end, "");
    case "move": {
      const { start, end } = pickStep(parsed, edit.from);
      if (edit.to < 0 || edit.to >= parsed.steps.length)
        throw new RangeError(`Cannot move to step ${edit.to}`);
      if (edit.to === edit.from) return source;
      const code = source.slice(start, end);
      const removed = removeStep(source, parsed, edit.from);
      return insertCode(removed, pickTest(removed, edit.test), edit.to, code);
    }
  }
}
