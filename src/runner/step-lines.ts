import { LocatorAssertions } from "../assert/locator-assertions.js";
import { PageAssertions } from "../assert/page-assertions.js";
import Page from "../browser/page.js";
import Locator from "../locator/locator.js";

/** Whether a run reports the line of the spec it is at: the environment says so (`samurai generate` asks for it) */
export const reportsLines = (): boolean =>
  process.env.SAMURAI_STEP_LINES === "1";

type StackListener = (stack: string) => void;

const listeners = new Set<StackListener>();
/** Answers a promise to wait for before the next `async` method of the page runs, or nothing */
let gate: (() => Promise<void> | undefined) | undefined;
let watching = false;

const AsyncFunction = (async () => {}).constructor;

/** Makes every method of a class, and of what it extends, say who called it */
function watch(type: { prototype: object }): void {
  for (
    let proto = type.prototype;
    proto !== Object.prototype;
    proto = Object.getPrototypeOf(proto) as object
  ) {
    for (const [name, property] of Object.entries(
      Object.getOwnPropertyDescriptors(proto),
    )) {
      const { value } = property as { value?: unknown };
      if (name === "constructor" || typeof value !== "function") continue;
      const method = value as (...args: unknown[]) => unknown;
      // Only an async method may wait: a sync one must answer at once
      const async = method instanceof AsyncFunction;
      Object.defineProperty(proto, name, {
        ...property,
        value(this: unknown, ...args: unknown[]) {
          if (listeners.size > 0) {
            const stack = new Error().stack ?? "";
            for (const listener of listeners) listener(stack);
          }
          const wait = async ? gate?.() : undefined;
          return wait
            ? wait.then(() => method.apply(this, args))
            : method.apply(this, args);
        },
      });
    }
  }
}

function ensureWatching(): void {
  if (watching) return;
  watching = true;
  for (const type of [Page, Locator, LocatorAssertions, PageAssertions])
    watch(type);
}

/**
 * Calls `listener` with the call stack of every use of the page, a locator or a check of one. `before`, when given,
 * is asked before each async one runs and may answer a promise it waits for. One test at a time: the returned
 * function ends it.
 */
export function watchStacks(
  listener: StackListener,
  before?: () => Promise<void> | undefined,
): () => void {
  ensureWatching();
  listeners.add(listener);
  if (before) gate = before;
  return () => {
    listeners.delete(listener);
    if (gate === before) gate = undefined;
  };
}

/** The lines of `file` in a call stack, innermost first */
export function linesIn(stack: string, file: string): number[] {
  const lines: number[] = [];
  for (
    let at = stack.indexOf(`${file}:`);
    at >= 0;
    at = stack.indexOf(`${file}:`, at + 1)
  ) {
    const line = Number.parseInt(stack.slice(at + file.length + 1), 10);
    if (line > 0) lines.push(line);
  }
  return lines;
}

/**
 * Calls `onLine` with each line of `file` that uses the page, a locator or a check of one, as the test gets to it.
 * One test at a time: the returned function ends it.
 */
export function watchLines(
  file: string,
  onLine: (line: number) => void,
): () => void {
  let last = 0;
  return watchStacks((stack) => {
    const [line] = linesIn(stack, file);
    if (line !== undefined && line !== last) onLine((last = line));
  });
}
