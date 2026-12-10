import { LocatorAssertions } from "../assert/locator-assertions.js";
import { PageAssertions } from "../assert/page-assertions.js";
import Page from "../browser/page.js";
import Locator from "../locator/locator.js";

/** Whether a run reports the line of the spec it is at: the environment says so (`samurai generate` asks for it) */
export const reportsLines = (): boolean =>
  process.env.SAMURAI_STEP_LINES === "1";

let listener: ((stack: string) => void) | undefined;
let watching = false;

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
          if (listener) listener(new Error().stack ?? "");
          return method.apply(this, args);
        },
      });
    }
  }
}

/**
 * Calls `onLine` with each line of `file` that uses the page, a locator or a check of one, as the test gets to it.
 * One test at a time: the next call replaces it, and the returned function ends it.
 */
export function watchLines(
  file: string,
  onLine: (line: number) => void,
): () => void {
  if (!watching) {
    watching = true;
    for (const type of [Page, Locator, LocatorAssertions, PageAssertions])
      watch(type);
  }
  let last = 0;
  listener = (stack) => {
    const at = stack.indexOf(`${file}:`);
    if (at < 0) return;
    const line = Number.parseInt(stack.slice(at + file.length + 1), 10);
    if (line > 0 && line !== last) onLine((last = line));
  };
  return () => (listener = undefined);
}
