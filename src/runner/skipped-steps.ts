import { readFile } from "node:fs/promises";
import logger from "../logger/index.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { TestSkippedStepEntry } from "../types/test.js";

/**
 * The steps of the test that do not run in `browser`: those the spec file limits to other browsers
 * (`if (browserName === "chrome") { … }`, see the step codec). They follow from the source alone, so they are known
 * before the test runs. A file that never names `browserName` is not parsed, and nothing here fails a test.
 */
export async function skippedSteps(
  test: { file: string; name: string },
  browser: SupportedBrowser,
): Promise<TestSkippedStepEntry[] | undefined> {
  try {
    const source = await readFile(test.file, "utf8");
    if (!source.includes("browserName")) return undefined;
    // Loaded only here: reading specs needs the TypeScript parser
    const { parseSpec } = await import("../steps/parse.js");
    const found = parseSpec(source).find(({ name }) => name === test.name);
    const entries = (found?.steps ?? []).flatMap(
      ({ step }, i): TestSkippedStepEntry[] =>
        step.kind !== "custom" &&
        step.browsers?.length &&
        !step.browsers.includes(browser)
          ? [{ step: i + 1, browsers: [...step.browsers] }]
          : [],
    );
    return entries.length > 0 ? entries : undefined;
  } catch (err) {
    logger.debug("Could not tell which steps are for other browsers", { err });
    return undefined;
  }
}
