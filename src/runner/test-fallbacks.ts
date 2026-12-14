import { readFile } from "node:fs/promises";
import type Page from "../browser/page.js";
import type { FallbackUse } from "../locator/fallback-log.js";
import logger from "../logger/index.js";
import type { TestFallbackEntry } from "../types/test.js";

/**
 * The steps of the test whose locator found its element with a fallback only, as the spec file has them. A step
 * that is not written as a step (a helper's locator) is left out, and nothing here fails a test.
 */
export async function fallbackEntries(
  page: Page | undefined,
  test: { file: string; name: string },
  uses: ReadonlyMap<string, FallbackUse>,
): Promise<TestFallbackEntry[] | undefined> {
  if (!page || uses.size === 0) return undefined;
  try {
    // Loaded only here: reading specs needs the TypeScript parser, which a run without stale locators never does
    const [{ parseSpec }, { chainToSource }, { locatorFromSpec }] =
      await Promise.all([
        import("../steps/parse.js"),
        import("../steps/emit.js"),
        import("../steps/build.js"),
      ]);
    const found = parseSpec(await readFile(test.file, "utf8")).find(
      ({ name }) => name === test.name,
    );
    const entries = (found?.steps ?? []).flatMap(
      ({ step }, i): TestFallbackEntry[] => {
        if (!("locator" in step) || step.locator.fallbacks.length === 0)
          return [];
        const use = uses.get(locatorFromSpec(page, step.locator).selector);
        const to = use && step.locator.fallbacks[use.fallback - 1];
        return to
          ? [
              {
                step: i + 1,
                from: chainToSource(step.locator.chain, step.locator.frames),
                to: chainToSource(to, step.locator.frames),
                single: use.single,
              },
            ]
          : [];
      },
    );
    return entries.length > 0 ? entries : undefined;
  } catch (err) {
    logger.debug("Could not tell which steps used a fallback", { err });
    return undefined;
  }
}
