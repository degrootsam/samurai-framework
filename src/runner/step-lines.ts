import { AsyncLocalStorage } from "node:async_hooks";
import { LocatorAssertions } from "../assert/locator-assertions.js";
import { PageAssertions } from "../assert/page-assertions.js";
import Page from "../browser/page.js";
import Locator from "../locator/locator.js";

/** Whether a run reports the line of the spec it is at: the environment says so (`samurai generate` asks for it) */
export const reportsLines = (): boolean =>
  process.env.SAMURAI_STEP_LINES === "1";

type StackListener = (stack: string) => void;

const listeners = new Set<StackListener>();
/** Asked when a use of the page has finished; the test goes on once the promise it may answer is done */
let settled: (() => Promise<void> | undefined) | undefined;
let watching = false;
/** Set inside a use of the page: what it does with the page itself is not the test's own use */
const inside = new AsyncLocalStorage<true>();

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null)?.then === "function";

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
      Object.defineProperty(proto, name, {
        ...property,
        value(this: unknown, ...args: unknown[]) {
          if (inside.getStore()) return method.apply(this, args);
          if (listeners.size > 0) {
            const stack = new Error().stack ?? "";
            for (const listener of listeners) listener(stack);
          }
          if (!settled) return method.apply(this, args);
          const result = inside.run(true, () => method.apply(this, args));
          if (!isThenable(result)) return result;
          // A use that answers a promise is done when it settles: the test goes on after what `settled` waits for.
          // The native `then` of a promise does not count as awaiting it (an assertion nobody awaits stays reported)
          const done = async (answer: unknown) => {
            // What `settled` does with the page is not the test's own use either
            await inside.run(true, () => settled?.());
            return answer;
          };
          return result instanceof Promise
            ? Promise.prototype.then.call(result, done)
            : Promise.resolve(result).then(done);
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
 * Calls `listener` with the call stack of every use of the page, a locator or a check of one, by the test (not the
 * uses one of them makes itself). `after`, when given, is asked when such a use has finished, before the test goes on,
 * and may answer a promise to wait for. One test at a time: the returned function ends it.
 */
export function watchStacks(
  listener: StackListener,
  after?: () => Promise<void> | undefined,
): () => void {
  ensureWatching();
  listeners.add(listener);
  if (after) settled = after;
  return () => {
    listeners.delete(listener);
    if (settled === after) settled = undefined;
  };
}

/** Runs `work` as the runner's own use of the page, not the test's: no listener hears of it */
export const untracked = <T>(work: () => Promise<T>): Promise<T> =>
  inside.run(true, work);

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
