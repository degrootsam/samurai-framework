/** A locator of the running test that found its element with a fallback only */
export interface FallbackUse {
  /** Which fallback found it, counting from 1 */
  fallback: number;
  /** It matched exactly one element */
  single: boolean;
}

let log: Map<string, FallbackUse> | undefined;

/** Starts noting the fallbacks that find elements, from nothing; a process runs one test at a time */
export function beginFallbackLog(): void {
  log = new Map();
}

/** What was noted, by the locator's description (`Locator.selector`), and stops noting */
export function endFallbackLog(): ReadonlyMap<string, FallbackUse> {
  const uses = log ?? new Map<string, FallbackUse>();
  log = undefined;
  return uses;
}

/**
 * Notes which part of a locator with fallbacks matched (0: the primary). A primary that matches is not stale,
 * whatever matched while the page was still loading. `count` counts the fallback's matches, once.
 */
export async function noteMatch(
  selector: string,
  index: number,
  count: () => Promise<number>,
): Promise<void> {
  if (!log) return;
  if (index === 0) {
    log.delete(selector);
    return;
  }
  if (log.get(selector)?.fallback === index) return;
  const into = log;
  into.set(selector, { fallback: index, single: (await count()) === 1 });
}
