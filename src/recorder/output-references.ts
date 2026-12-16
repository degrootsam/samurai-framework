import { BUILT_IN_FIXTURES } from "../flows/core/built-in-fixtures.js";
import type { FixtureOutputRef, Step, UrlTemplate } from "../steps/model.js";
import { IDENTIFIER } from "../steps/emit.js";
import type { RecorderEvent } from "./normalise.js";
import type { SpecWriter } from "./spec-source.js";

/** The non-secret outputs of the fixtures set up for a recording, by fixture name, in the order they were set up */
export type SetUpOutputs = Readonly<
  Record<string, Readonly<Record<string, string | number | boolean>>>
>;

/** A value shorter than this is too likely to match by chance ("1", "a") */
const MIN_LENGTH = 2;

/**
 * Each output value that a step may stand for, with the output it reads; when two outputs have the same value, the
 * one of the fixture set up first wins
 */
function referencesOf(outputs: SetUpOutputs): Map<string, FixtureOutputRef> {
  const found = new Map<string, FixtureOutputRef>();
  for (const [fixture, values] of Object.entries(outputs)) {
    if (!IDENTIFIER.test(fixture) || BUILT_IN_FIXTURES.has(fixture)) continue;
    for (const [path, value] of Object.entries(values)) {
      const text = String(value);
      if (!IDENTIFIER.test(path) || text.length < MIN_LENGTH || found.has(text))
        continue;
      found.set(text, { fixture, path });
    }
  }
  return found;
}

/**
 * A URL with each whole path segment or query value that equals an output written as that output; undefined when
 * none does. The scheme and host are left alone
 */
function urlWithReferences(
  url: string,
  refs: ReadonlyMap<string, FixtureOutputRef>,
): UrlTemplate | undefined {
  const tokens = url.split(/([/?&=#])/);
  // The origin's tokens (`https:`, ``, `host`) come before the third `/` of an absolute URL
  let slashes = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? 0 : 3;
  let section: "path" | "query" | "hash" = "path";
  const parts: UrlTemplate["parts"] = [];
  let text = "";
  let replaced = false;
  tokens.forEach((token, i) => {
    const before = tokens[i - 1];
    if (i % 2 === 1) {
      if (token === "/" && section === "path") slashes++;
      if (token === "?" && section === "path") section = "query";
      if (token === "#") section = "hash";
      text += token;
      return;
    }
    const ref = refs.get(token);
    const whole =
      (section === "path" && before === "/" && slashes >= 3) ||
      (section === "query" && before === "=");
    if (ref && whole) {
      if (text) parts.push(text);
      parts.push(ref);
      text = "";
      replaced = true;
    } else text += token;
  });
  if (text) parts.push(text);
  return replaced ? { parts } : undefined;
}

/** The step with the values that equal an output written as that output, or the step as it is */
function stepWithReferences(
  step: Step,
  refs: ReadonlyMap<string, FixtureOutputRef>,
): Step {
  if (step.kind === "fill" && step.value.kind === "literal") {
    const ref = refs.get(step.value.value);
    return ref ? { ...step, value: { kind: "fixture", ...ref } } : step;
  }
  if (step.kind === "goto" && typeof step.url === "string") {
    const url = urlWithReferences(step.url, refs);
    return url ? { ...step, url } : step;
  }
  if (
    step.kind === "expect" &&
    (step.expectation.matcher === "toHaveText" ||
      step.expectation.matcher === "toContainText") &&
    typeof step.expectation.expected === "string"
  ) {
    const ref = refs.get(step.expectation.expected);
    return ref
      ? { ...step, expectation: { ...step.expectation, expected: ref } }
      : step;
  }
  return step;
}

/**
 * The recorder event with a typed value, a URL or a checked text that matches a fixture's output written as a
 * reference to it (`order.id`, `` `/orders/${order.id}` ``). Secret outputs are never in `outputs`, so never written
 */
export function withOutputReferences(
  event: RecorderEvent,
  outputs: SetUpOutputs | undefined,
): RecorderEvent {
  if (event.op === "remove" || !outputs) return event;
  const refs = referencesOf(outputs);
  if (refs.size === 0) return event;
  const step = stepWithReferences(event.step, refs);
  return step === event.step ? event : { ...event, step };
}

/**
 * Writes the event with its references to fixture outputs (`withOutputReferences`); when the spec can't take them
 * (the test's callback can't destructure the fixture, a stored variable has its name), the event as it was recorded
 */
export function writeWithReferences(
  writer: SpecWriter,
  recorded: RecorderEvent,
  outputs: SetUpOutputs | undefined,
): { event: RecorderEvent; text: string } {
  const event = withOutputReferences(recorded, outputs);
  if (event !== recorded)
    try {
      return { event, text: writer.write(event) };
    } catch {
      // Written as recorded below
    }
  return { event: recorded, text: writer.write(recorded) };
}
