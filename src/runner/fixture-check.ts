import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { projectDir } from "../config/config.js";
import { maskText } from "../config/mask.js";
import logger from "../logger/index.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { RegisteredTestCase } from "../types/test.js";
import { beginOutputs, endOutputs } from "../wait/output-sink.js";
import {
  FixtureCheckLog,
  type FixtureCheckLine,
  type HarCounts,
  type NetworkCounts,
} from "./fixture-check-log.js";
import { phaseSummary } from "./fixture-check-summary.js";
import type { FixtureLayers } from "./fixture-defs.js";
import { optionsIn } from "./fixture-files.js";
import { networkOptions } from "./fixture-network.js";
import { FixtureScope } from "./fixture-scope.js";
import { FixtureSetupError } from "./fixture-start.js";
import { effectiveFixtureUse } from "./fixture-use.js";
import { buildTestFixtures } from "./fixtures.js";
import {
  launchRecordingBrowser,
  prepareRecordingBrowser,
} from "./launch-browser.js";
import type { PreparedRun } from "./prepare-run.js";
import { withProject, type ProjectOptions } from "./project.js";
import { activeProjectFixtures } from "./project-fixtures.js";
import { TestInfoImpl } from "./test-info.js";
import { effectiveUse } from "./use-options.js";

export type { FixtureCheckLine } from "./fixture-check-log.js";

/** What `checkFixture` takes: the project, the fixture and how to run it */
export interface CheckFixtureOptions extends ProjectOptions {
  /** The fixture to check, by name */
  name: string;
  /** The browser to check in. @default the config's first */
  browser?: SupportedBrowser;
  /** The browser's debugging port. @default DEFAULT_PORT */
  port?: number;
  /** Stops the check: what was set up is torn down and the browser closed */
  signal?: AbortSignal;
  /** Hears each phase start and finish, and each line of the log as it happens */
  onEvent?: (event: FixtureCheckEvent) => void;
}

/** What a check tells while it runs */
export type FixtureCheckEvent =
  | {
      type: "phase";
      phase: "setup" | "teardown";
      status: "running" | "passed" | "failed";
      /** When it finished */
      durationMs?: number;
      /** A phase that failed: what went wrong, secrets masked */
      error?: string;
      /** A phase that passed: what it did, in a few words (see `FixtureCheckResult.setup.summary`) */
      summary?: string;
    }
  | ({ type: "log" } & FixtureCheckLine);

/** How a check of one fixture went */
export interface FixtureCheckResult {
  name: string;
  /** The environment it ran in */
  environment: string;
  status: "passed" | "failed";
  /** The phase that failed */
  failedIn?: "setup" | "teardown";
  /** Milliseconds from the start of the setup to the end of the teardown */
  durationMs: number;
  setup: {
    status: "passed" | "failed";
    durationMs: number;
    error?: string;
    /**
     * When it passed, what it did, secrets masked: the requests the `request` fixture made ("POST /orders, POST
     * /orders/4812/pay"), or for an `auth` fixture "Logged in, check passed" or "Restored session, check passed",
     * for a `network` fixture "2 rules applied" or, replaying a HAR file, "34 requests in the file". Absent when it did nothing
     */
    summary?: string;
  };
  /** `not-run` when the setup failed: nothing was set up */
  teardown: {
    status: "passed" | "failed" | "not-run";
    durationMs?: number;
    error?: string;
    /** When it passed, what it did: the requests made, "Rules removed" for a `network` fixture's rules, else "Nothing to clean up" */
    summary?: string;
  };
  /** The declared outputs that are not secret */
  outputs: Record<string, string | number | boolean>;
  /** The names of the secret outputs; their values are never told */
  secretOutputs: string[];
  /** What the fixture did, one line each, secrets masked */
  log: FixtureCheckLine[];
  /** A `network` fixture with rules: what its rules did while the check opened the base URL */
  network?: NetworkCounts;
  /** A `network` fixture that replays a HAR file: the requests it answered from the file and the ones it had no answer for */
  har?: HarCounts;
}

const messageOf = (error: unknown) =>
  maskText(error instanceof Error ? error.message : String(error));

/** A test that is not in any spec: what a fixture checked on its own is set up for */
function checkTest(name: string): RegisteredTestCase {
  const title = `check ${name}`;
  return {
    name: title,
    titlePath: [title],
    file: path.join(projectDir(), "samurai.config.ts"),
    suite: {},
    function: async () => undefined,
  };
}

/**
 * Sets one fixture of the project up and tears it down again, in a browser of its own, as a test that attaches it
 * would get it: its dependencies first, its option values from the config and the environment. Records its outputs
 * and a log of what it did. A `network` fixture opens the environment's `baseURL` after its setup, so its rules have
 * requests to answer. Throws for a fixture the project does not have or that the environment turns off, before
 * anything runs; a fixture that fails resolves with a failed result.
 * @param options The project, the fixture's `name`, the `environment`, `headless` (default true), `browser`, `signal`
 * and `onEvent`
 * @example
 *  const result = await checkFixture({ projectDir: "/work/shop", name: "order", environment: "staging" });
 */
export async function checkFixture(
  options: CheckFixtureOptions,
): Promise<FixtureCheckResult> {
  const { name, browser, port, signal, onEvent, ...project } = options;
  return withProject(
    { ...project, headless: project.headless ?? true },
    (run) => checkIn(run, { name, browser, port, signal, onEvent }),
  );
}

type CheckInput = Pick<
  CheckFixtureOptions,
  "name" | "browser" | "port" | "signal" | "onEvent"
>;

async function checkIn(
  run: PreparedRun,
  input: CheckInput,
): Promise<FixtureCheckResult> {
  const { name } = input;
  const { settings } = run;
  const layers = activeProjectFixtures()?.layers;
  const defs = layers?.get(name);
  const def = defs?.[defs.length - 1];
  if (!layers || !def)
    throw new Error(
      `checkFixture(): unknown fixture "${name}". ${layers?.size ? `Known fixtures: ${[...layers.keys()].join(", ")}` : "The project has no fixtures"}`,
    );
  const test = checkTest(name);
  const use = await effectiveFixtureUse(test);
  if (use.disabled.has(name))
    throw new Error(
      `checkFixture(): fixture "${name}" is turned off in ${settings.environment}`,
    );
  const browserName = await prepareRecordingBrowser(input);
  const launched = await launchRecordingBrowser(browserName, {
    ...input,
    headless: settings.headless,
    use: await effectiveUse(test),
    baseURL: settings.baseURL,
  });
  // Stopping closes the browser: a setup still running fails on it, and what was set up is torn down
  const stop = () => void launched.browser.close().catch(() => undefined);
  input.signal?.addEventListener("abort", stop, { once: true });
  try {
    const result = await setUpAndDown(run, input, {
      layers,
      test,
      launched,
      browserName,
      use,
      secretOutputs: (def.outputs ?? [])
        .filter((output) => output.secret)
        .map((output) => output.name),
    });
    if (input.signal?.aborted) throw new Error("checkFixture(): stopped");
    return result;
  } finally {
    input.signal?.removeEventListener("abort", stop);
    await launched.browser.close().catch(() => undefined);
  }
}

interface Prepared {
  layers: FixtureLayers;
  test: RegisteredTestCase;
  launched: { browser: Browser; page: Page };
  browserName: SupportedBrowser;
  use: Awaited<ReturnType<typeof effectiveFixtureUse>>;
  secretOutputs: string[];
}

/** The check itself, on an open page: setup, the base URL for a network fixture, teardown */
async function setUpAndDown(
  run: PreparedRun,
  { name, onEvent }: CheckInput,
  prepared: Prepared,
): Promise<FixtureCheckResult> {
  const { settings } = run;
  const { page } = prepared.launched;
  const tell = (event: FixtureCheckEvent) => {
    try {
      onEvent?.(event);
    } catch (err) {
      logger.debug("A check listener threw", { err });
    }
  };
  const log = new FixtureCheckLog(page, settings.baseURL, (line) =>
    tell({ type: "log", ...line }),
  );
  const request = log.requestFixture(await effectiveUse(prepared.test));
  const resultDir = await mkdtemp(path.join(os.tmpdir(), "samurai-check-"));
  const scope = new FixtureScope(
    prepared.layers,
    buildTestFixtures({
      launched: prepared.launched,
      browserName: prepared.browserName,
      workerIndex: 0,
      run,
      test: prepared.test,
      options: {},
      sink: beginOutputs([]),
      info: new TestInfoImpl({
        test: prepared.test,
        browserName: prepared.browserName,
        workerIndex: 0,
        retry: 0,
        settings: { baseURL: settings.baseURL, timeout: settings.timeout },
        resultDir,
        outputDir: path.join(resultDir, "attachments"),
      }),
      request,
      device: { isMobile: false, hasTouch: false },
    }),
    {
      options: prepared.use.options,
      disabled: prepared.use.disabled,
      environment: settings.environment,
    },
  );
  const file = activeProjectFixtures()?.files.get(name);
  const kind = file?.kind;
  const network = kind === "network";
  const replay =
    file && network
      ? networkOptions(file, optionsIn(file, settings.environment))
      : undefined;
  if (replay && "har" in replay)
    log.harCounts.blocked = replay.notFound === "abort";
  const summaryOf = (phase: "setup" | "teardown") => {
    const summary = phaseSummary(phase, {
      ...log.takePhase(),
      ...(kind && { kind }),
      ...(replay && "har" in replay && { har: true }),
    });
    return summary === undefined ? {} : { summary };
  };
  const begin = performance.now();
  try {
    tell({ type: "phase", phase: "setup", status: "running" });
    let setupError: string | undefined;
    try {
      await scope.prepareNames([name]);
      if (network)
        await openBase(page, settings.baseURL, log, settings.timeout);
    } catch (error) {
      // The checked fixture's own failure reads as its reason; a dependency's keeps its name
      setupError = messageOf(
        error instanceof FixtureSetupError && error.fixture === name
          ? error.reason
          : error,
      );
    }
    const setupMs = performance.now() - begin;
    const setupDone = summaryOf("setup");
    const setup: FixtureCheckResult["setup"] = {
      status: setupError ? "failed" : "passed",
      durationMs: setupMs,
      ...(setupError ? { error: setupError } : setupDone),
    };
    tell({ type: "phase", phase: "setup", ...setup });
    const entry = scope.report().find((one) => one.name === name);
    let teardown: FixtureCheckResult["teardown"] = { status: "not-run" };
    if (setupError) {
      // What its dependencies set up still goes, but the fixture itself never was
      const late = await scope.teardown(settings.timeout);
      if (late)
        logger.debug("A dependency failed after the setup failed", { late });
    } else {
      tell({ type: "phase", phase: "teardown", status: "running" });
      const start = performance.now();
      const error = await scope.teardown(settings.timeout);
      const done = summaryOf("teardown");
      teardown = {
        status: error ? "failed" : "passed",
        durationMs: performance.now() - start,
        ...(error ? { error: messageOf(error) } : done),
      };
      tell({
        type: "phase",
        phase: "teardown",
        ...teardown,
      } as FixtureCheckEvent);
    }
    const failedIn = setupError
      ? "setup"
      : teardown.status === "failed"
        ? "teardown"
        : undefined;
    return {
      name,
      environment: settings.environment,
      status: failedIn ? "failed" : "passed",
      ...(failedIn && { failedIn }),
      durationMs: performance.now() - begin,
      setup,
      teardown,
      outputs: Object.fromEntries(
        Object.entries(entry?.outputs ?? {}).map(([key, value]) => [
          key,
          typeof value === "string" ? maskText(value) : value,
        ]),
      ),
      secretOutputs: prepared.secretOutputs,
      log: [...log.lines],
      ...(replay &&
        ("har" in replay
          ? { har: { ...log.harCounts } }
          : { network: { ...log.counts } })),
    };
  } finally {
    log.close();
    await request.dispose().catch(() => undefined);
    endOutputs();
    await rm(resultDir, { recursive: true, force: true }).catch(
      () => undefined,
    );
  }
}

/** Opens the base URL and waits for its requests, so a network fixture's rules get to answer some */
async function openBase(
  page: Page,
  baseURL: string | undefined,
  log: FixtureCheckLog,
  timeout: number,
): Promise<void> {
  if (baseURL === undefined) {
    log.line("nothing to open: this environment has no baseURL");
    return;
  }
  try {
    await page.navigateTo(baseURL);
    await page.waitForLoadState("networkidle", { timeout });
  } catch (error) {
    // A rule may abort the page itself: the log shows that request failing
    logger.debug("The base URL did not load during a fixture check", { error });
  }
}
