import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import type { PageFixtures } from "../runner/page-fixtures.js";
import type { PreparedRun } from "../runner/prepare-run.js";
import { parseSpec } from "../steps/parse.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { FixtureEvent } from "../types/test.js";
import type { Recorder } from "./recorder.js";
import { recordingFixtures } from "./session-replay.js";
import { applyUse, type RecordUse, type SpecWriter } from "./spec-source.js";

/** What the toolbar says while a recording restarts with other fixtures */
const RESTARTING = "Setting up fixtures…";

/**
 * Restarts a recording with other fixtures ("Restart with changes"): writes `use` into the test's own `use`, tears the
 * current fixtures down, sets the test's fixtures up again and reloads the page at its current URL. Nothing is
 * recorded meanwhile; the steps recorded so far stay. Resolves to the fixtures now set up; a setup that fails throws
 * a `ReplayError` (the ones set up before it are cleaned up) and the recording goes on without fixtures.
 */
export async function restartRecording(input: {
  use: RecordUse;
  writer: SpecWriter;
  testIndex: number;
  file: string;
  page: Page;
  browser: Browser;
  browserName: SupportedBrowser;
  run: PreparedRun;
  recorder: Recorder;
  /** The fixtures set up now: they are torn down first */
  fixtures: PageFixtures | undefined;
  onFixture?: ((event: FixtureEvent) => void) | undefined;
}): Promise<PageFixtures | undefined> {
  const source = input.writer.rewrite((text) =>
    applyUse(text, input.testIndex, input.use),
  );
  const test = parseSpec(source)[input.testIndex];
  if (!test) throw new RangeError(`There is no test ${input.testIndex}`);
  let next: PageFixtures | undefined;
  await input.recorder.hold(RESTARTING);
  try {
    await input.fixtures?.teardown();
    const url = await input.page.url();
    next = await recordingFixtures({
      file: input.file,
      test,
      page: input.page,
      browser: input.browser,
      browserName: input.browserName,
      run: input.run,
      ...(input.onFixture && { onFixture: input.onFixture }),
    });
    if (url !== "about:blank") await input.page.goto(url);
  } finally {
    // After the reload's navigation, which the recorder's queue drops while it holds
    await input.recorder.startRecording();
  }
  return next;
}
