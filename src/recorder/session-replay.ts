import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { loadRawConfig, projectDir } from "../config/config.js";
import { maskText } from "../config/mask.js";
import { ReplayError, replaySteps } from "../agent/replay.js";
import { projectFixtureCatalog } from "../runner/project-fixtures.js";
import {
  setUpPageFixtures,
  type PageFixtures,
} from "../runner/page-fixtures.js";
import type { PreparedRun } from "../runner/prepare-run.js";
import type { ParsedTest } from "../steps/model.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { FixtureEvent } from "../types/test.js";
import type { Recorder } from "./recorder.js";
import type { RecordResult } from "./session.js";

/** Time (ms) a replayed action waits for its element, as the agent's replay */
const REPLAY_TIMEOUT = 10000;

/** A stored value the recording read: by a replayed `store` step, or by Store a value in the toolbar (secrets masked) */
export type StoredValue = (name: string, value: string) => void;

/** Step `n` of `total` (1-based) is being replayed; `text` is its statement, secrets masked */
export type ReplayProgress = (n: number, total: number, text: string) => void;

/** Whether the project's config has fixtures; a config that cannot be read has none here */
async function projectHasFixtures(): Promise<boolean> {
  try {
    const config = await loadRawConfig();
    return projectFixtureCatalog(config, projectDir()).length > 0;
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
  /** Hears each fixture's setup and teardown, its error text masked */
  onFixture?: (event: FixtureEvent) => void;
  /** Fixtures left out of this recording */
  without?: readonly string[];
}): Promise<PageFixtures | undefined> {
  const { onFixture } = input;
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
      ...(onFixture && {
        onFixture: (event: FixtureEvent) =>
          onFixture(
            event.error === undefined
              ? event
              : { ...event, error: maskText(event.error) },
          ),
      }),
      ...(input.without?.length && { omit: new Set(input.without) }),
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
async function replayBefore(input: {
  test: ParsedTest;
  at: number;
  page: Page;
  browserName: SupportedBrowser;
  run: PreparedRun;
  onStep?: ReplayProgress | undefined;
  onStored?: StoredValue | undefined;
  fixtures?: Readonly<Record<string, unknown>> | undefined;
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
      browserName: input.browserName,
      variables: run.settings.variables,
      secret: (name) => run.secrets.get(name),
      inputs,
      ...(input.fixtures && { fixtures: input.fixtures }),
      ...(input.onStep && { onStep: input.onStep }),
      ...(input.onStored && { onStored: input.onStored }),
    },
  );
}

/** What a replay before recording needs besides `replayBefore`'s input */
interface ReplayIntoInput {
  test: ParsedTest;
  at: number;
  page: Page;
  browserName: SupportedBrowser;
  run: PreparedRun;
  /** Started with `replaying`: shows the progress in its toolbar */
  recorder: Recorder;
  /** Settles when the person stops: the signal, the window or the toolbar's Stop */
  ended: Promise<void>;
  onStep?: ReplayProgress | undefined;
  onStored?: StoredValue | undefined;
  onFailed?: ((error: ReplayError) => Promise<void>) | undefined;
  /** The values of the fixtures set up for the test: replayed steps read their outputs */
  fixtures?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Replays steps `0…at-1` for a recording that continues a test. Returns the index to record from: `at`, or the
 * failed step's when `onFailed` resolves (the person records from there); undefined when the person stopped during
 * the replay or instead. A failed step without `onFailed`, or any other error, is thrown.
 */
export async function replayInto(
  input: ReplayIntoInput,
): Promise<number | undefined> {
  const { recorder } = input;
  const replay = replayBefore({
    ...input,
    onStep: (n, total, text) => {
      recorder.replayProgress(`Replaying ${n} of ${total}…`);
      input.onStep?.(n, total, text);
    },
  });
  // Stopping wins the race; the replay that then fails (its page is gone) is not reported
  replay.catch(() => undefined);
  let failed: ReplayError;
  try {
    const done = await Promise.race([
      replay.then(() => true),
      input.ended.then(() => false),
    ]);
    return done ? input.at : undefined;
  } catch (error) {
    if (
      !(error instanceof ReplayError) ||
      error.step === undefined ||
      !input.onFailed
    )
      throw error;
    failed = error;
  }
  const step = failed.step!;
  recorder.replayProgress(`Replay stopped at step ${step}.`);
  const record = await Promise.race([
    input.onFailed(failed).then(() => true),
    input.ended.then(() => false),
  ]);
  return record ? step - 1 : undefined;
}

/** The result of a recording that was stopped before it recorded anything */
export function emptyResult(
  file: string,
  test: string,
  folder: { relative: string },
  use: RecordResult["use"],
): RecordResult {
  return {
    file,
    test,
    events: [],
    secrets: [],
    unsetSecrets: [],
    files: [],
    missingFiles: [],
    filesFolder: folder.relative,
    filesIgnored: false,
    firstFiles: false,
    use,
  };
}
