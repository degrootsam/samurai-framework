import type Page from "../browser/page.js";
import { loadRawConfig, projectDir } from "../config/config.js";
import { maskDeep, maskText } from "../config/mask.js";
import {
  launchRecordingBrowser,
  prepareRecordingBrowser,
  recordingUse,
} from "../recorder/session-browser.js";
import { projectFixtureCatalog } from "../runner/project-fixtures.js";
import { withProject } from "../runner/project.js";
import { runSamurai, type RunSamurai } from "../runner/samurai-process.js";
import { LiveView } from "./live-view.js";
import { loadInstructions } from "./instructions.js";
import { resolveLimits } from "./limits.js";
import { runLoop, type RunTally } from "./loop.js";
import { assertModelObject } from "./model.js";
import { generateKind } from "./generate-kind.js";
import { personAsks } from "./person-asks.js";
import { PersonDriving } from "./person-driving.js";
import { ReplayError } from "./replay.js";
import { ReplayFixError } from "./verify/replay-fix.js";
import { modelRefusal, type ModelRefusal } from "./refusal.js";
import type { PageSetup, RunKind, RunSink, RunVerifier } from "./run-kind.js";
import { toSdkTools, type AiModule } from "./sdk-tools.js";
import { AgentController } from "./session.js";
import { Snapshotter } from "./snapshot.js";
import { secretSites } from "./tools/secret-sites.js";
import { OriginPolicy } from "./tools/origins.js";
import { withNotes } from "./tools/note.js";
import { ACTION_TIMEOUT, type ToolContext } from "./tools/context.js";
import type { PersonRecording } from "./take-over.js";
import type {
  AgentEndReason,
  AgentOptions,
  AgentResult,
  AgentSession,
  BaseAgentOptions,
} from "./types.js";

/** What a run needs from outside, replaced in tests */
export interface RunDeps {
  importAi?: () => Promise<AiModule>;
  /** Called with the page once the browser is open (a test plays the person with it) */
  onPage?: (page: Page) => void;
  /** Runs the project's `samurai` command, for `verify` */
  runSamurai?: RunSamurai;
}

const NO_PAGE_OPENING = "No page is open yet: start with navigate.";

async function loadAi(deps: RunDeps): Promise<AiModule> {
  try {
    return await (deps.importAi ?? (() => import("ai")))();
  } catch (error) {
    const missing = (error as { code?: string }).code;
    throw new Error(
      missing === "ERR_MODULE_NOT_FOUND" || deps.importAi
        ? 'agent(): the "ai" package is not installed. Install it, and a provider package for your model, with: npm install ai zod @ai-sdk/anthropic'
        : `agent(): could not load the "ai" package: ${(error as Error).message}`,
    );
  }
}

/** The fixtures of the project's config, for the prompt; the agent works without them */
async function fixturesOf(options: BaseAgentOptions) {
  try {
    const config = options.config ?? (await loadRawConfig());
    return projectFixtureCatalog(config, projectDir());
  } catch {
    return [];
  }
}

/** The http(s) URLs among `urls`, relative ones against `base`: the sites replayed steps opened */
function webOrigins(urls: readonly string[], base: string | undefined) {
  return urls.flatMap((url) => {
    try {
      const resolved = new URL(url, base).href;
      return /^https?:/.test(resolved) ? resolved : [];
    } catch {
      return [];
    }
  });
}

function endReason(
  controller: AgentController,
  tally: RunTally,
  limit: "step-limit" | "token-limit" | undefined,
  failed: boolean,
): AgentEndReason {
  const stopped = controller.stopReason;
  if (stopped) return stopped;
  if (failed) return "error";
  if (tally.finished) return "finished";
  return limit ?? "finished";
}

/**
 * Starts a run; its work goes on in the background and `result` settles when it ends. The kind says what the run
 * records, which tools it has and what guards the page; the default writes a spec.
 */
export function startAgent<
  O extends BaseAgentOptions = AgentOptions,
  S extends RunSink = RunSink,
>(
  options: O,
  deps: RunDeps = {},
  kind: RunKind<O, S> = generateKind as unknown as RunKind<O, S>,
): AgentSession {
  assertModelObject(options.model);
  const limits = resolveLimits(options.limits);
  const person: { hooks?: PersonRecording; driving?: PersonDriving } = {};
  const controller = new AgentController(
    {
      begin: async () => {
        await person.driving?.begin();
        await person.hooks?.begin();
      },
      end: async () => {
        await person.driving?.end();
        return (await person.hooks?.end()) ?? "";
      },
    },
    options.onEvent,
  );
  options.signal?.addEventListener("abort", () => controller.stop(), {
    once: true,
  });
  if (options.signal?.aborted) controller.stop();
  const tally: RunTally = {
    modelCalls: 0,
    tokens: 0,
    counted: 0,
    finished: false,
  };
  const done: {
    steps?: S;
    summary?: string;
    verifier?: RunVerifier;
    error?: string;
    refusal?: ModelRefusal;
    limit?: "step-limit" | "token-limit";
    /** Set when the replay of the existing steps threw: the step that failed, when the error names one */
    replay?: { step?: number; tried?: "kept" | "failed" };
    text: string;
  } = { text: "" };

  const work = async () => {
    const ai = await loadAi(deps);
    await withProject(options, async (run) => {
      const { settings } = run;
      const instructions = loadInstructions(projectDir());
      const startUrl = options.url ?? settings.baseURL;
      const prepared = await prepareRecordingBrowser({
        ...(options.browser && { browser: options.browser }),
        ...(options.port !== undefined && { port: options.port }),
        signal: controller.signal,
      });
      const steps = kind.sink(options, {
        baseURL: settings.baseURL,
        emit: (event) => controller.emit(event),
      });
      done.steps = steps;
      const use = await recordingUse(kind.test?.(steps, options));
      const { browser, page } = await launchRecordingBrowser(prepared, {
        ...(options.port !== undefined && { port: options.port }),
        signal: controller.signal,
        headless: options.headless ?? false,
        use,
        baseURL: settings.baseURL,
      });
      let live: LiveView | undefined;
      let fixtures: PageSetup | undefined;
      person.driving = new PersonDriving(page, browser, {
        emit: (event) => controller.emit(event),
        follow: (shown) => live?.follow(shown),
      });
      try {
        deps.onPage?.(page);
        const catalog = await fixturesOf(options);
        const inReplay = (error: unknown): never => {
          done.replay = {
            ...(error instanceof ReplayError &&
              error.step !== undefined && { step: error.step }),
            ...(error instanceof ReplayFixError && { tried: error.tried }),
          };
          throw error;
        };
        const watch = () => {
          if (!options.liveView) return;
          live = new LiveView(
            page,
            {
              emit: (event) => controller.emit(event),
              frame: (event) => controller.emitFrame(event),
              person: () => controller.takenOver,
            },
            options.liveView === true ? {} : options.liveView,
          );
          live.start();
        };
        const placed = kind.placesPage?.(steps) === true;
        if (placed) watch();
        // The test's fixtures first, as in a run: before the page goes anywhere
        fixtures = await Promise.resolve(
          kind.fixtures?.(steps, {
            page,
            browser,
            browserName: prepared,
            run,
            projectHasFixtures: catalog.length > 0,
            signal: controller.signal,
            emit: (event) => controller.emit(event),
          }),
        ).catch(inReplay);
        if (!placed) {
          if (options.url !== undefined) await page.goto(options.url);
          else if (settings.baseURL !== undefined)
            await page.navigateTo(settings.baseURL);
          watch();
        }
        const replayed = await Promise.resolve(
          kind.replay?.(steps, {
            page,
            browserName: prepared,
            variables: settings.variables,
            secret: (name) => run.secrets.get(name),
            emit: (event) => controller.emit(event),
          }),
        ).catch(inReplay);
        const current = await page.url();
        const onWeb = /^https?:/.test(current);
        const snapshots = new Snapshotter(page, {
          secretFields: options.secretFields ?? [],
        });
        if (onWeb) kind.opened?.(steps, current);
        const origins = new OriginPolicy([
          ...(options.allowedOrigins ?? []),
          ...(onWeb ? [current] : startUrl ? [startUrl] : []),
          ...webOrigins(replayed ?? [], settings.baseURL),
        ]);
        person.hooks = kind.person({
          page,
          sink: steps,
          snapshots,
          ...(settings.baseURL !== undefined && { baseURL: settings.baseURL }),
        });
        const context: ToolContext = {
          goal: options.goal,
          page,
          browserName: prepared,
          snapshots,
          steps,
          origins,
          secrets: {
            allowed: options.secrets ?? [],
            get: (name) => run.secrets.get(name),
            sites: secretSites(
              options.secretSites,
              settings.baseURL ?? (onWeb ? current : startUrl),
            ),
          },
          variables: settings.variables,
          vision: options.vision === true,
          actionTimeout: ACTION_TIMEOUT,
          ask: (question, choices) => controller.ask(question, choices),
          finish: (summary) => {
            done.summary = summary;
            tally.finished = true;
          },
          emit: (event) => controller.emit(event),
          ...(live && { live }),
          secretOnScreen: false,
          ...(options.rememberSecretSites === true && {
            rememberSecretSites: true,
          }),
        };
        const asks = personAsks(controller);
        await kind.guard?.(page, steps, {
          options,
          ask: (question, choices, send) =>
            controller.ask(question, choices, { send }),
          emit: (event) => controller.emit(event),
        });
        const verifier = kind.verifier?.(context, steps, options, {
          page,
          variables: settings.variables,
          secret: (name) => run.secrets.get(name),
          run: deps.runSamurai ?? runSamurai,
          again: fixtures?.again,
          ...asks,
          browserName: prepared,
          environment: options.environment,
          signal: controller.signal,
        });
        if (verifier) done.verifier = verifier;
        const system = kind.prompt(
          {
            instructions: instructions.text,
            fixtures: catalog,
            secrets: options.secrets ?? [],
            variables: Object.keys(settings.variables),
            origins: origins.list(),
            vision: options.vision === true,
            narrate: Boolean(options.liveView),
          },
          options,
          steps,
        );
        const openingPage = onWeb
          ? `The browser is open on ${current}. This is the page now:\n\n${maskText((await snapshots.take()).text)}`
          : undefined;
        const first = openingPage === undefined ? NO_PAGE_OPENING : "";
        const own = kind.tools(context, steps, options, {
          browser,
          use,
          approve: asks.approvePermissions,
        });
        const tools = toSdkTools(
          ai,
          withNotes(
            verifier?.wrap(own) ?? own,
            context,
            Boolean(options.liveView),
          ),
          {
            wait: () => controller.gate(),
            note: async () => controller.takeNote(),
          },
        );
        const outcome = await runLoop({
          ai,
          model: options.model,
          system,
          prompt: kind.opening(options, first, steps),
          ...(openingPage === undefined ? {} : { page: openingPage }),
          tools,
          controller,
          limits,
          tally,
        });
        done.text = outcome.text;
        const left = tally.finished ? kind.replayLeft?.(steps) : undefined;
        if (left) inReplay(left);
        if (outcome.limit) done.limit = outcome.limit;
      } finally {
        await person.driving?.end().catch(() => undefined);
        await live?.stop().catch(() => undefined);
        await person.hooks?.dispose().catch(() => undefined);
        await fixtures?.teardown().catch(() => undefined);
        await browser.close().catch(() => undefined);
      }
    });
  };

  const stopTimer = controller.watchTime(limits.timeoutMs);
  const result: Promise<AgentResult> = work()
    .then(() => false)
    .catch((error: unknown) => {
      done.error = maskText(
        error instanceof Error ? error.message : String(error),
      );
      done.refusal = modelRefusal(error);
      return true;
    })
    .then(async (failed) => {
      stopTimer();
      await controller.settle();
      const steps = done.steps;
      const reason = endReason(controller, tally, done.limit, failed);
      if (!tally.finished) done.verifier?.restore();
      const verdict = done.verifier?.verdict;
      if (steps) kind.ended?.(steps, verdict);
      const summary = done.summary ?? (done.text.trim() || undefined);
      const ended: AgentResult = maskDeep({
        reason,
        ...(reason === "finished" && summary !== undefined && { summary }),
        ...(reason === "error" &&
          done.error !== undefined && { error: done.error }),
        ...(reason === "error" && done.refusal && { refusal: done.refusal }),
        ...(reason === "error" &&
          done.replay && {
            failedIn: "replay" as const,
            ...(done.replay.step !== undefined && {
              replayStep: done.replay.step,
            }),
            ...(done.replay.tried && { replayFix: done.replay.tried }),
          }),
        file: steps?.file ?? kind.file(options),
        test: steps?.testName ?? "",
        steps: steps?.total ?? steps?.count ?? 0,
        ...(verdict && { verdict }),
        ...(steps?.changes?.length && { edits: [...steps.changes] }),
        ...(steps?.permissions && { permissions: steps.permissions }),
        secrets: steps ? kind.secrets(steps) : [],
        tokens: tally.tokens,
      });
      controller.end(ended);
      return ended;
    });

  return {
    events: controller.events,
    result,
    answer: (id, text) => controller.answer(id, text),
    pause: () => controller.pause(),
    resume: () => controller.resume(),
    takeOver: () => controller.takeOver(),
    handBack: () => controller.handBack(),
    input: (input) =>
      controller.takenOver
        ? (person.driving?.input(input) ?? Promise.resolve())
        : Promise.resolve(),
    chooseFiles: (files) =>
      person.driving?.chooseFiles(files) ?? Promise.resolve(),
    stop: () => controller.stop(),
  };
}
