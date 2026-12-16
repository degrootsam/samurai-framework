import ts from "typescript";
import { optionsObject, setKey, setOption } from "./options-object.js";
import { parseSpecFile } from "./parse.js";
import { FIXTURE_NAME } from "./test-use.js";
import { splice } from "./text.js";

/** A change to the source: `start` to `end` becomes `text` */
interface Edit {
  start: number;
  end: number;
  text: string;
}

function checkName(method: string, name: string): void {
  if (!FIXTURE_NAME.test(name))
    throw new Error(
      `${method}(): fixture name ${JSON.stringify(name)} must match ${FIXTURE_NAME}`,
    );
}

const parse = (source: string) =>
  ts.createSourceFile("spec.ts", source, ts.ScriptTarget.Latest, true);

const keyText = (name: ts.PropertyName | undefined) =>
  name && (ts.isIdentifier(name) || ts.isStringLiteral(name))
    ? name.text
    : undefined;

/** Every node below `node`, depth first */
function each(node: ts.Node, visit: (node: ts.Node) => void): void {
  node.forEachChild((child) => {
    visit(child);
    each(child, visit);
  });
}

/**
 * The `use` objects of a spec: the `use` of a test's options object, and the object of a `test.use({ … })` call.
 * Any `use: { … }` written inside a call's arguments counts as the first.
 */
function useObjects(file: ts.SourceFile): ts.ObjectLiteralExpression[] {
  const found: ts.ObjectLiteralExpression[] = [];
  each(file, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "use" &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    )
      found.push(node.arguments[0]);
    else if (
      ts.isPropertyAssignment(node) &&
      keyText(node.name) === "use" &&
      ts.isObjectLiteralExpression(node.initializer)
    )
      found.push(node.initializer);
  });
  return found;
}

/** A property key renamed, its quotes kept */
const renameKey = (
  name: ts.PropertyName,
  file: ts.SourceFile,
  to: string,
): Edit => ({
  start: name.getStart(file),
  end: name.end,
  text: ts.isStringLiteral(name) ? JSON.stringify(to) : to,
});

/** The edits that rename `from` in one `use` object: its key in `fixtures`, and its `<from>Options` key */
function useEdits(
  use: ts.ObjectLiteralExpression,
  file: ts.SourceFile,
  from: string,
  to: string,
): Edit[] {
  const edits: Edit[] = [];
  for (const property of use.properties) {
    const key = keyText(property.name);
    if (key === `${from}Options`) {
      edits.push(
        ts.isShorthandPropertyAssignment(property)
          ? {
              start: property.name.getStart(file),
              end: property.name.end,
              text: `${to}Options: ${from}Options`,
            }
          : renameKey(property.name!, file, `${to}Options`),
      );
    } else if (
      key === "fixtures" &&
      ts.isPropertyAssignment(property) &&
      ts.isObjectLiteralExpression(property.initializer)
    )
      for (const one of property.initializer.properties)
        if (keyText(one.name) === from && ts.isPropertyAssignment(one))
          edits.push(renameKey(one.name, file, to));
  }
  return edits;
}

/** Whether `node` is the name a declaration gives (a variable, a parameter, a function or class) */
const declares = (node: ts.Identifier) => {
  const { parent } = node;
  return (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent)) &&
    parent.name === node
  );
};

/** Whether `node` is a name that is not a variable: a property after a dot, a key, a label */
const notAVariable = (node: ts.Identifier) => {
  const { parent } = node;
  return (
    ((ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isQualifiedName(parent)) &&
      (parent as { name?: ts.Node }).name === node) ||
    ts.isLabeledStatement(parent) ||
    ts.isBreakOrContinueStatement(parent)
  );
};

/** The function of the test whose body starts at `bodyStart` */
function testFunction(
  file: ts.SourceFile,
  bodyStart: number,
): ts.ArrowFunction | ts.FunctionExpression | undefined {
  let found: ts.ArrowFunction | ts.FunctionExpression | undefined;
  each(file, (node) => {
    if (
      !found &&
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isBlock(node.body) &&
      node.body.getStart(file) + 1 === bodyStart
    )
      found = node;
  });
  return found;
}

/** The identifiers called `name` from `start` to `end` */
function identifiersIn(
  file: ts.SourceFile,
  name: string,
  start: number,
  end: number,
): ts.Identifier[] {
  const found: ts.Identifier[] = [];
  each(file, (node) => {
    if (
      ts.isIdentifier(node) &&
      node.text === name &&
      node.getStart(file) >= start &&
      node.end <= end
    )
      found.push(node);
  });
  return found;
}

/** The edits that rename the parameter `from` of one test function, and what in its body reads it */
function parameterEdits(
  fn: ts.ArrowFunction | ts.FunctionExpression,
  file: ts.SourceFile,
  testName: string,
  from: string,
  to: string,
): Edit[] {
  const pattern = fn.parameters[0]?.name;
  if (!pattern || !ts.isObjectBindingPattern(pattern)) return [];
  const element = pattern.elements.find(
    (one) =>
      keyText(one.propertyName) === from ||
      (!one.propertyName &&
        ts.isIdentifier(one.name) &&
        one.name.text === from),
  );
  if (!element) return [];
  if (element.propertyName) return [renameKey(element.propertyName, file, to)];
  const edits: Edit[] = [renameKey(element.name as ts.Identifier, file, to)];
  for (const node of identifiersIn(
    file,
    from,
    fn.body.getStart(file),
    fn.end,
  )) {
    if (declares(node))
      throw new Error(
        `renameFixture(): test "${testName}" declares a name "${from}" of its own; rename it by hand`,
      );
    if (notAVariable(node)) continue;
    edits.push(
      ts.isShorthandPropertyAssignment(node.parent)
        ? { start: node.getStart(file), end: node.end, text: `${from}: ${to}` }
        : { start: node.getStart(file), end: node.end, text: to },
    );
  }
  return edits;
}

/** The line a statement whose full start (with the comments above it) is `fullStart` starts on */
function lineOf(file: ts.SourceFile, fullStart: number): number {
  let start = fullStart;
  each(file, (node) => {
    if (start === fullStart && node.getFullStart() === fullStart)
      start = node.getStart(file);
  });
  return file.getLineAndCharacterOfPosition(start).line + 1;
}

/**
 * Renames a fixture in a spec file: in every test, its key in `use.fixtures`, its options key (`use.orderOptions` to
 * `use.invoiceOptions`), the test function's parameter (`{ order }` to `{ invoice }`) and everything in the test's
 * body that reads it (`order.id`), and the same keys in `test.use({ … })` calls. The rest stays byte for byte. Throws
 * before changing anything when a test that names the fixture cannot be read by the codec, naming that test.
 * @param source The spec file's text
 * @param from The fixture's name now
 * @param to Its new name
 * @example
 *  renameFixture(source, "order", "invoice");
 */
export function renameFixture(
  source: string,
  from: string,
  to: string,
): string {
  checkName("renameFixture", from);
  checkName("renameFixture", to);
  const file = parse(source);
  const { tests, unparsed } = parseSpecFile(source);
  for (const test of unparsed)
    if (identifiersIn(file, from, test.start, test.end).length > 0)
      throw new Error(
        `renameFixture(): the test on line ${lineOf(file, test.start)} can't be read, and it names "${from}"; rename it by hand`,
      );
  const edits = useObjects(file).flatMap((use) =>
    useEdits(use, file, from, to),
  );
  for (const test of tests) {
    const fn = testFunction(file, test.bodyStart);
    if (!test.fixtures) {
      if (fn && identifiersIn(file, from, fn.getStart(file), fn.end).length > 0)
        throw new Error(
          `renameFixture(): test "${test.name}" can't be read: its function does not destructure its fixtures`,
        );
      continue;
    }
    if (fn) edits.push(...parameterEdits(fn, file, test.name, from, to));
  }
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, edit) => splice(text, edit.start, edit.end, edit.text),
      source,
    );
}

/** The object at `range` without `key`: undefined when it does not have the key, `null` when nothing would be left */
function without(
  source: string,
  range: { start: number; end: number },
  path: readonly string[],
): string | null | undefined {
  const object = optionsObject(source, range);
  const [key, ...rest] = path;
  const property = object.properties.find((one) => one.key === key);
  if (!property || !key) return undefined;
  if (rest.length > 0) {
    if (!property.object) return undefined;
    const inner = without(source, property.object, rest);
    if (inner !== null) return inner;
  }
  return setKey(source, object, key, undefined) ?? null;
}

/** One removal of `name` from the first place that has it, or undefined when none has */
function removeOnce(source: string, name: string): string | undefined {
  const paths = [["fixtures", name], [`${name}Options`]];
  for (const test of parseSpecFile(source).tests) {
    if (!test.options) continue;
    const use = optionsObject(source, test.options).properties.find(
      (property) => property.key === "use",
    )?.object;
    if (!use) continue;
    for (const path of paths) {
      const next = without(source, use, path);
      if (next === null) return setOption(source, test, "use", undefined);
      if (next !== undefined) return next;
    }
  }
  const file = parse(source);
  for (const use of useObjects(file)) {
    const range = { start: use.getStart(file), end: use.end };
    for (const path of paths) {
      const next = without(source, range, path);
      if (next === null) return splice(source, range.start, range.end, "{}");
      if (next !== undefined) return next;
    }
  }
  return undefined;
}

/**
 * Takes a fixture out of a spec file: out of every test's `use.fixtures` and `test.use({ … })` call, with its options
 * (`use.orderOptions`). The test function's parameter and the steps that read it stay as they are. The rest stays
 * byte for byte; a `use` left empty goes, and an options object left empty too.
 * @param source The spec file's text
 * @param name The fixture's name
 * @example
 *  removeFixture(source, "order");
 */
export function removeFixture(source: string, name: string): string {
  checkName("removeFixture", name);
  let next = source;
  for (let changed = removeOnce(next, name); changed !== undefined;)
    [next, changed] = [changed, removeOnce(changed, name)];
  return next;
}
