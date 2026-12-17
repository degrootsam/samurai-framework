import { existsSync } from "node:fs";
import path from "node:path";
import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { loadRawConfig, projectDir } from "../config/config.js";
import { loadSecrets } from "../config/secrets.js";
import { filesFolder, isFolderIgnored } from "../project/index.js";
import type { PreparedRun } from "../runner/prepare-run.js";
import { withProject, type ProjectOptions } from "../runner/project.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { FixtureEvent } from "../types/test.js";
import type { FixtureOptionValues, ParsedTest } from "../steps/model.js";
import { parseSpec } from "../steps/parse.js";
import type { RecorderEvent } from "./normalise.js";
import type { LoginCheck } from "./toolbar/types.js";
import {
  missingFileText,
  type MissingFile,
  type Recorder,
} from "./recorder.js";
import {
  launchRecordingBrowser,
  prepareRecordingBrowser,
  recordingUse,
} from "./session-browser.js";
import type { ReplayError } from "../agent/replay.js";
import {
  emptyResult,
  recordingFixtures,
  replayInto,
  type ReplayProgress,
  type StoredValue,
} from "./session-replay.js";
import { resultSecrets, toolbarOptions } from "./session-secrets.js";
import {
  prepareSpec,
  readSpec,
  SpecWriter,
  type RecordUse,
} from "./spec-source.js";
import { restartRecording } from "./session-restart.js";
import { withRecordingServers } from "./session-servers.js";
import { writeWithReferences } from "./output-references.js";

export { pickTest } from "./spec-source.js";
export { resultSecrets, toolbarOptions } from "./session-secrets.js";

export interface RecordSpecOptions extends ProjectOptions {
  /** The spec file, absolute or relative to the project folder. Created when `create` is given and it doesn't exist */
  file: string;
  /** The test to record into: its full name (or a part that is unique), or its index in the file. Optional when the file has one test */
  test?: string | number;
  /** Add a test with this title to the file (and create the file) instead of recording into an existing one */
  create?: string;
  /**
   * Index the first recorded step gets. @default after the last step of the test.
   * The browser starts on `url` (or the base URL), not where steps `0…at-1` would leave it, unless `replay` is set
   */
  at?: number;
  /**
   * Continue an existing test: set up its fixtures, as a run would, then replay steps `0…at-1` (checks and evidence
   * skipped) before recording, so the page is where they leave it. A step that fails, or custom code, stops the
   * recording before anything is written (see `onReplayFailed`): the error is a `ReplayError` that names the step.
   * @default false
   */
  replay?: boolean;
  /** Called before each step that `replay` plays, with its 1-based number, the total and its statement (secrets masked) */
  onReplay?: ReplayProgress;
  /** What each stored value read in this recording: a replayed `store` step's, or one the toolbar stored (secrets masked) */
  onStored?: StoredValue;
  /**
   * With `replay`: a step could not be replayed. The browser stays open on the page as it is; resolve to record from
   * there, before the failed step (which stays after the new ones). Stopping while it waits ends the recording with
   * nothing written. Without it the `ReplayError` is thrown.
   */
  onReplayFailed?: (error: ReplayError) => Promise<void>;
  /** The page to start on. @default the environment's base URL; without one the browser starts blank */
  url?: string;
  /** The browser to record in. @default the first of the config's `browsers`, else Firefox */
  browser?: SupportedBrowser;
  /** The browser's debugging port. @default DEFAULT_PORT (9223) */
  port?: number;
  /** Run the browser without a window. A person can't use it then, so this is only for tests of the recorder itself. Never read from the config, the environment or `CI`: a recording always opens a window. @default false */
  headless?: boolean;
  /** Aborting ends the recording, like closing the browser window */
  signal?: AbortSignal;
  /** Called after each step is written to the file, with the file's new content */
  onEvent?: (event: RecorderEvent, source: string) => void;
  /**
   * Called once with the recording's first status right after `onStarted` resolves (`{ state: "recording" }`,
   * and `toolbar: false` if the toolbar had already failed to load), then whenever the recording is paused
   * or resumed, or the toolbar fails (or comes back) on a page. Statuses that arrive while `onStarted` runs are held
   * and sent once it resolves, after the first status.
   */
  onStatus?: (status: {
    state: "recording" | "paused";
    toolbar: boolean;
  }) => void;
  /** A picked or dropped file wasn't saved (over 50 MB, or unreadable); `text` is the warning to show */
  onMissingFile?: (file: MissingFile, text: string) => void;
  /**
   * Called once the browser is open and recording. `restart` changes the fixtures mid-recording ("Restart with
   * changes"): it writes `use` into the test's own `use`, tears the fixtures down, sets them up again and reloads the
   * page at its URL; the steps recorded so far stay. A setup that fails rejects with a `ReplayError`, and the recording
   * goes on without fixtures
   */
  onStarted?: (context: {
    page: Page;
    browser: Browser;
    restart: (use: RecordUse) => Promise<void>;
  }) => void | Promise<void>;
  /**
   * The fixtures the test attaches (`true`) or turns off (`false`), written into the test's own `use` before the
   * recording starts, so they are set up first (and in every run of the test). @default what the test and its
   * groups already use
   */
  use?: RecordUse;
  /**
   * Called as each fixture of the test starts and finishes its setup (before the recording starts) and its teardown
   * (after it stops). A setup that fails ends the recording before anything is recorded: the error is a `ReplayError`
   */
  onFixture?: (event: FixtureEvent) => void;
  /** Fixtures left out of this recording only: the test keeps them ("Record without it") */
  without?: string[];
  /**
   * Recording the login test of an auth fixture: the toolbar shows a hint bar that names the fixture
   * (`fixtureLabel`) and offers Pick login check, which records a `toBeVisible` check on the element picked and
   * reports it to `onLoginCheck`
   */
  loginCheck?: { fixtureLabel: string };
  /**
   * With `loginCheck`: the person chose the element that shows they're logged in. `locator` is its locator as code
   * without `page.` (`getByRole("button", { name: "Log out" })`), which an auth fixture's `check: { locator }` takes;
   * `label` is how the toolbar names it (`button "Log out"`). Called again when they change it
   */
  onLoginCheck?: (check: LoginCheck) => void;
}

type Status = Parameters<NonNullable<RecordSpecOptions["onStatus"]>>[0];

/** The test's own `use` as `RecordResult` gives it */
const useOf = (test: ParsedTest): RecordResult["use"] => ({
  ...(test.use?.fixtures && { fixtures: { ...test.use.fixtures } }),
  ...(test.use?.fixtureOptions && {
    fixtureOptions: { ...test.use.fixtureOptions },
  }),
});

/** What a recording returns; every field is always present, empty when there is nothing to report. */
export interface RecordResult {
  file: string;
  /** Full name of the test the steps went into */
  test: string;
  events: RecorderEvent[];
  /** Names the recorded steps read with `secrets.<NAME>`: they must be set before the test can run */
  secrets: string[];
  /** Those of `secrets` that have no value in the recording's environment yet, read when the recording ended */
  unsetSecrets: string[];
  /** Files stored in (or reused from) the files folder, project-relative */
  files: string[];
  /** Files the steps point at that weren't saved: they must be added before the test can run */
  missingFiles: MissingFile[];
  /** The files folder is git-ignored: CI won't have the files */
  filesIgnored: boolean;
  /** The files folder, relative to the project with forward slashes ("" for the project root) */
  filesFolder: string;
  /** The files folder was created by this recording */
  firstFiles: boolean;
  /** The test's own `use` as the spec now has it: the fixtures it attaches or turns off, and their option values */
  use: {
    fixtures?: Record<string, boolean>;
    fixtureOptions?: Record<string, FixtureOptionValues>;
  };
}

/**
 * Opens a browser window and records what the person does into a spec file, step by step, until `signal`
 * aborts or the window is closed. Every step is written to the file as it happens, as a minimal edit. The config's
 * `webServer`s that don't answer yet are started first and stopped at the end.
 * @example
 *  await recordSpec({ file: "tests/login.spec.ts", create: "signs in", environment: "staging" });
 */
export async function recordSpec(
  options: RecordSpecOptions,
): Promise<RecordResult> {
  return withProject(options, async (run) =>
    withRecordingServers(
      {
        config: await loadRawConfig(),
        settings: run.settings,
        projectDir: projectDir(),
        signal: options.signal,
      },
      () => record(options, run),
    ),
  );
}

/** {@link recordSpec} in its prepared project, with the web servers up */
async function record(
  options: RecordSpecOptions,
  run: PreparedRun,
): Promise<RecordResult> {
  const { settings } = run;
  const file = path.resolve(projectDir(), options.file);
  const existing = readSpec(file, options);
  // Before the spec is touched: a recording without its browser changes nothing
  const browserName = await prepareRecordingBrowser(options);
  const spec = prepareSpec(file, existing, options);
  const { testIndex, at } = spec;
  const continuing = options.replay === true && options.create === undefined;
  const withFixtures =
    continuing ||
    spec.test.use?.fixtures !== undefined ||
    spec.test.use?.fixtureOptions !== undefined;
  const writer = new SpecWriter(spec.source, file, testIndex);

  const use = await recordingUse(
    options.create !== undefined ? undefined : { file, name: spec.testName },
  );
  const { browser, page } = await launchRecordingBrowser(browserName, {
    ...options,
    headless: options.headless ?? false,
    use,
    baseURL: settings.baseURL,
  });
  const loaded = await loadRawConfig();
  const folder = filesFolder(projectDir(), loaded.filesDir);
  const hadFolder = existsSync(folder.absolute);
  let recorder: Recorder | undefined;
  let fixtures: Awaited<ReturnType<typeof recordingFixtures>> = undefined;
  // A restart running now: the teardown at the end waits for it
  let restarting: Promise<unknown> | undefined;
  const addedSecrets = new Set<string>();
  // Statuses that come while `onStarted` runs wait behind the first one, which is always the first
  let waiting: Status[] | undefined = [];
  let toolbarLoaded = true;
  const onStatus = (status: Status) => {
    toolbarLoaded = status.toolbar;
    if (waiting) waiting.push(status);
    else options.onStatus?.(status);
  };
  let stopRequested!: () => void;
  const stopped = new Promise<void>((resolve) => (stopRequested = resolve));
  let windowClosed = false;
  void browser.exited.then(() => (windowClosed = true));
  // The person stops: the signal, the window or the toolbar's Stop
  const ended = new Promise<void>((resolve) => {
    if (options.signal?.aborted) return resolve();
    options.signal?.addEventListener("abort", () => resolve(), {
      once: true,
    });
    void browser.exited.then(resolve);
    void stopped.then(resolve);
  });
  // Only a test with steps before `at` is replayed; an empty one records at once
  const replaying = continuing && at > 0;
  try {
    const start = options.url ?? settings.baseURL;
    // The test's fixtures first, as in a run: before the page goes anywhere
    if (withFixtures)
      fixtures = await recordingFixtures({
        file,
        test: spec.test,
        page,
        browser,
        browserName,
        run,
        ...(options.onFixture && { onFixture: options.onFixture }),
        ...(options.without && { without: options.without }),
      });
    if (options.url !== undefined) await page.goto(options.url);
    else if (settings.baseURL !== undefined)
      await page.navigateTo(settings.baseURL);
    recorder = await page.record({
      at,
      initialGoto: at === 0 && start !== undefined,
      replaying,
      ...(settings.baseURL !== undefined && { baseURL: settings.baseURL }),
      toolbar: {
        ...(await toolbarOptions(
          run,
          spec.source,
          projectDir(),
          loaded,
          testIndex,
        )),
        projectDir: projectDir(),
        ...(options.onStatus && { onStatus }),
        onSecretAdded: (name) => addedSecrets.add(name),
        ...(options.onStored && { onStored: options.onStored }),
        ...(options.loginCheck && { loginCheck: options.loginCheck }),
        ...(options.onLoginCheck && { onLoginCheck: options.onLoginCheck }),
        onStop: () => stopRequested(),
      },
      files: {
        projectDir: projectDir(),
        ...(loaded.filesDir !== undefined && { filesDir: loaded.filesDir }),
        onMissing: (file) =>
          options.onMissingFile?.(file, missingFileText(file, folder.relative)),
      },
      onEvent: (recorded) => {
        const { event, text } = writeWithReferences(
          writer,
          recorded,
          fixtures?.outputs,
        );
        options.onEvent?.(event, text);
      },
    });
    const from = replaying
      ? await replayInto({
          test: spec.test,
          at,
          page,
          browserName,
          run,
          recorder,
          ended,
          onStep: options.onReplay,
          onStored: options.onStored,
          onFailed: options.onReplayFailed,
          fixtures: fixtures?.values,
        })
      : at;
    // Stopped during the replay (or after a step failed): nothing was recorded
    if (from === undefined)
      return emptyResult(file, spec.testName, folder, useOf(spec.test));
    if (replaying)
      await recorder.startRecording(from, from === 0 && start !== undefined);
    const live = recorder;
    const restart = async (next: RecordUse) => {
      await restarting?.catch(() => undefined);
      const current = fixtures;
      fixtures = undefined;
      const running = restartRecording({
        use: next,
        writer,
        testIndex,
        file,
        page,
        browser,
        browserName,
        run,
        recorder: live,
        fixtures: current,
        onFixture: options.onFixture,
      });
      restarting = running;
      fixtures = await running;
    };
    await options.onStarted?.({ page, browser, restart });
    const queued = waiting ?? [];
    waiting = undefined;
    options.onStatus?.({ state: "recording", toolbar: toolbarLoaded });
    for (const status of queued) options.onStatus?.(status);

    await ended;
  } finally {
    // With the window gone there is nothing to ask: what was reported before is in the file
    if (recorder && !windowClosed) await recorder.stop().catch(() => undefined);
    await restarting?.catch(() => undefined);
    await fixtures?.teardown().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  const secrets = resultSecrets(writer.events, addedSecrets);
  // Read again: the toolbar may have written new ones to the .env file
  const set = loadSecrets(settings.environment);
  const unsetSecrets = secrets.filter((name) => !set.has(name));
  const files = recorder?.storedFiles ?? [];
  const missingFiles = recorder?.missingFiles ?? [];
  return {
    file,
    test: spec.testName,
    events: writer.events,
    secrets,
    unsetSecrets,
    files,
    missingFiles,
    filesFolder: folder.relative,
    filesIgnored:
      files.length + missingFiles.length > 0 &&
      (await isFolderIgnored(projectDir(), folder.relative)),
    firstFiles: !hadFolder && files.length > 0,
    // As the spec has it now: a restart may have changed it
    use: useOf(parseSpec(writer.content)[testIndex] ?? spec.test),
  };
}
