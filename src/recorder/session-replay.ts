import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { loadRawConfig } from "../config/config.js";
import { maskText } from "../config/mask.js";
import { ReplayError, replaySteps } from "../agent/replay.js";
import { fixtureCatalog } from "../runner/fixture-registry.js";
import {
  setUpPageFixtures,
  type PageFixtures,
} from "../runner/page-fixtures.js";
import type { PreparedRun } from "../runner/prepare-run.js";
import type { ParsedTest } from "../steps/model.js";
import type { SupportedBrowser } from "../types/browser.js";

/** Time (ms) a replayed action waits for its element, as the agent's replay */
const REPLAY_TIMEOUT = 10000;

/** Step `n` of `total` (1-based) is being replayed; `text` is its statement, secrets masked */
export type ReplayProgress = (n: number, total: number, text: string) => void;

/** Whether the project's config has fixtures; a config that cannot be read has none here */
async function projectHasFixtures(): Promise<boolean> {
  try {
    const config = await loadRawConfig();
    return fixtureCatalog(config.fixtures ?? []).length > 0;
  } catch {
    return false;
  }
}

/**
 * Sets up the fixtures the test would get in a run, on the recording's page, before the page goes anywhere. A
 * fixture that fails throws a `ReplayError` without a step.
 */
export async function recordingFixtures(input: {
  file: string;
  test: ParsedTest;
  page: Page;
  browser: Browser;
  browserName: SupportedBrowser;
  run: PreparedRun;
}): Promise<PageFixtures | undefined> {
  try {
    return await setUpPageFixtures({
      file: input.file,
      testName: input.test.name,
      requested: input.test.fixtures?.names ?? [],
      page: input.page,
      browser: input.browser,
      browserName: input.browserName,
      run: input.run,
      projectHasFixtures: await projectHasFixtures(),
    });
  } catch (error) {
    throw new ReplayError(
      maskText(error instanceof Error ? error.message : String(error)),
    );
  }
}

/**
 * Plays the test's steps before `at` on the page, so the recording continues from the state they lead to (see
 * `replaySteps`: checks and evidence are skipped, custom code stops it). Throws a `ReplayError` naming the step.
 */
export async function replayBefore(input: {
  test: ParsedTest;
  at: number;
  page: Page;
  run: PreparedRun;
  onStep?: ReplayProgress | undefined;
}): Promise<void> {
  const { test, run } = input;
  const inputs = Object.fromEntries(
    (test.inputs ?? []).map(({ name, default: value }) => [name, value]),
  );
  await replaySteps(
    input.page,
    test.steps.slice(0, input.at).map(({ step }) => step),
    {
      timeout: REPLAY_TIMEOUT,
      variables: run.settings.variables,
      secret: (name) => run.secrets.get(name),
      inputs,
      ...(input.onStep && { onStep: input.onStep }),
    },
  );
}
