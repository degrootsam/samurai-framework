import type { ExpectedText, FixtureOutputRef, Step } from "./model.js";

export { keptByPattern, patternGroup } from "./pattern.js";

/** A name that can stand alone in code: a letter or `_` first, then letters, digits and `_` */
const STORED_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Names a stored value can't take: the fixtures and globals a test reads, and the words JavaScript reserves */
const TAKEN_NAMES = new Set(
  "page expect env secrets inputs outputs test request browser context generatedFile await break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof let new null return static super switch this throw true try typeof undefined var void while with yield".split(
    " ",
  ),
);

/** What is wrong with `name` as a stored value's name, as the Name field shows it; undefined when nothing is */
export function storedNameProblem(name: string): string | undefined {
  if (!STORED_NAME.test(name))
    return "Use letters, digits and _, starting with a letter";
  if (TAKEN_NAMES.has(name)) return `“${name}” is already used by the test`;
  return undefined;
}

/** The expected text of a check, when it has one */
function expectedOf(step: Step): ExpectedText | undefined {
  if (step.kind !== "expect" && step.kind !== "expectPage") return undefined;
  const { expectation } = step;
  return "expected" in expectation && typeof expectation.expected !== "number"
    ? expectation.expected
    : undefined;
}

/** The variables a step reads: its URL, its value or its expected text */
export function variablesUsed(step: Step): string[] {
  if (step.kind === "goto")
    return typeof step.url === "string"
      ? []
      : step.url.parts.flatMap((part) =>
          typeof part !== "string" && "variable" in part ? [part.variable] : [],
        );
  if (step.kind === "fill" && step.value.kind === "variable")
    return [step.value.name];
  const expected = expectedOf(step);
  return typeof expected === "object" && "variable" in expected
    ? [expected.variable]
    : [];
}

/** The fixture outputs a step reads (`order.id`): in its URL, its value or its expected text */
export function fixturesUsed(step: Step): FixtureOutputRef[] {
  if (step.kind === "goto")
    return typeof step.url === "string"
      ? []
      : step.url.parts.flatMap((part) =>
          typeof part !== "string" && "fixture" in part ? [part] : [],
        );
  if (step.kind === "fill")
    return step.value.kind === "fixture" ? [step.value] : [];
  const expected = expectedOf(step);
  return typeof expected === "object" && "fixture" in expected
    ? [expected]
    : [];
}

/** Why a step can't run as written: it reads a variable no step before it stores, or stores one a step before it stores */
export type VariableProblem =
  | { step: number; kind: "not-stored"; name: string }
  | { step: number; kind: "stored-twice"; name: string };

/**
 * The problems of a test's variables, by step index: a variable read before (or without) the step that stores it,
 * and a name stored a second time (`const` declares it once). Empty when every variable is stored once, before use.
 */
export function variableProblems(steps: readonly Step[]): VariableProblem[] {
  const stored = new Set<string>();
  const problems: VariableProblem[] = [];
  steps.forEach((step, index) => {
    for (const name of variablesUsed(step))
      if (!stored.has(name))
        problems.push({ step: index, kind: "not-stored", name });
    if (step.kind !== "store") return;
    if (stored.has(step.name))
      problems.push({ step: index, kind: "stored-twice", name: step.name });
    stored.add(step.name);
  });
  return problems;
}

/** The step with variable `from` called `to`, where it stores or reads it; other steps come back unchanged */
export function renameVariable(step: Step, from: string, to: string): Step {
  if (step.kind === "store")
    return step.name === from ? { ...step, name: to } : step;
  if (step.kind === "goto" && typeof step.url !== "string")
    return {
      ...step,
      url: {
        parts: step.url.parts.map((part) =>
          typeof part !== "string" &&
          "variable" in part &&
          part.variable === from
            ? { variable: to }
            : part,
        ),
      },
    };
  if (
    step.kind === "fill" &&
    step.value.kind === "variable" &&
    step.value.name === from
  )
    return { ...step, value: { kind: "variable", name: to } };
  const expected = expectedOf(step);
  if (
    (step.kind === "expect" || step.kind === "expectPage") &&
    typeof expected === "object" &&
    "variable" in expected &&
    expected.variable === from
  )
    return {
      ...step,
      expectation: { ...step.expectation, expected: { variable: to } },
    } as Step;
  return step;
}
