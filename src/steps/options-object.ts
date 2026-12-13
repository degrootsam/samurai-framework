import ts from "typescript";
import type { ParsedTest } from "./model.js";
import { indentOf, splice } from "./text.js";

/** The name of a property written as an identifier or a string; undefined for a computed one */
export function keyOf(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name)
    ? name.text
    : undefined;
}

/** A property of an object literal in the source, with its offsets */
interface PropertyAt {
  key: string | undefined;
  start: number;
  end: number;
  valueStart: number;
  /** The value is `{}` or `[]` */
  emptyList: boolean;
  /** The value, when it is an object literal */
  object?: ObjectAt;
}

/** An object literal in the source: where it starts and ends, and its properties */
interface ObjectAt {
  start: number;
  end: number;
  properties: PropertyAt[];
}

function objectAt(
  object: ts.ObjectLiteralExpression,
  file: ts.SourceFile,
  at: (offset: number) => number,
): ObjectAt {
  return {
    start: at(object.getStart(file)),
    end: at(object.end),
    properties: object.properties.map((property) => {
      const assignment = property as ts.PropertyAssignment;
      const value = assignment.initializer;
      return {
        key: keyOf(assignment.name),
        start: at(assignment.getStart(file)),
        end: at(assignment.end),
        valueStart: at(value.getStart(file)),
        emptyList:
          (ts.isObjectLiteralExpression(value) &&
            value.properties.length === 0) ||
          (ts.isArrayLiteralExpression(value) && value.elements.length === 0),
        ...(ts.isObjectLiteralExpression(value) && {
          object: objectAt(value, file, at),
        }),
      };
    }),
  };
}

/** The options object at `range`, parsed on its own, with offsets mapped back into the source */
export function optionsObject(
  source: string,
  range: { start: number; end: number },
): ObjectAt {
  const file = ts.createSourceFile(
    "options.ts",
    `(${source.slice(range.start, range.end)})`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const statement = file.statements[0] as ts.ExpressionStatement;
  const object = (statement.expression as ts.ParenthesizedExpression)
    .expression as ts.ObjectLiteralExpression;
  return objectAt(object, file, (offset) => offset - 1 + range.start);
}

/**
 * Sets `key` of `object` to the source `text`: replaces its value, or adds it after the last property, on a line of
 * its own when the object is written over several lines. Without `text` the property is taken out. Undefined when
 * the property to take out is the only one: the caller takes the object out instead
 */
export function setKey(
  source: string,
  object: ObjectAt,
  key: string,
  text: string | undefined,
): string | undefined {
  const { properties } = object;
  const index = properties.findIndex((property) => property.key === key);
  const property = properties[index];
  if (text === undefined) {
    if (!property) return source;
    if (properties.length === 1) return undefined;
    return index > 0
      ? splice(source, properties[index - 1]!.end, property.end, "")
      : splice(source, property.start, properties[1]!.start, "");
  }
  if (property) return splice(source, property.valueStart, property.end, text);
  const last = properties[properties.length - 1];
  if (!last)
    return splice(source, object.start, object.end, `{ ${key}: ${text} }`);
  const multiline = source
    .slice(object.start, properties[0]!.start)
    .includes("\n");
  const separator = multiline ? `\n${indentOf(source, last.start)}` : " ";
  return splice(source, last.end, last.end, `,${separator}${key}: ${text}`);
}

/**
 * Sets one key of the test's options object to the source `text` (making the object when there is none), or takes
 * it out without `text`, and the whole object when nothing but empty lists would be left. The rest of the object
 * and its layout stay as they are
 */
export function setOption(
  source: string,
  parsed: ParsedTest,
  key: string,
  text: string | undefined,
): string {
  if (!parsed.options)
    return text === undefined
      ? source
      : splice(
          source,
          parsed.titleEnd,
          parsed.titleEnd,
          `, { ${key}: ${text} }`,
        );
  const object = optionsObject(source, parsed.options);
  const others = object.properties.filter((property) => property.key !== key);
  // An empty list that is there still goes (the parse leaves it out), so an object of only empty lists is removed
  if (text === undefined && others.every((other) => other.emptyList))
    return others.length === object.properties.length
      ? source
      : splice(source, parsed.titleEnd, parsed.options.end, "");
  return setKey(source, object, key, text)!;
}
