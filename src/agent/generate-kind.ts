import { resultSecrets } from "../recorder/session-secrets.js";
import { buildSystemPrompt } from "./prompt.js";
import { questionsSection } from "./plan/questions.js";
import { StepRecorder } from "./recording.js";
import type { RunKind } from "./run-kind.js";
import { hasCode, runBefore } from "./run-before.js";
import { maskText } from "../config/mask.js";
import { setUpPageFixtures } from "../runner/page-fixtures.js";
import { DEFAULT_PORT } from "../runner/ports.js";
import { ReplayError, replaySteps } from "./replay.js";
import { runWritten } from "./verify/run-written.js";
import {
  allowReplayFix,
  cannotFix,
  fixingReplay,
  replayFixSection,
  replayLeft,
  startReplayFix,
} from "./verify/replay-fix.js";
import { CodeFixer } from "./verify/code-fixer.js";
import { DEFAULT_REPAIRS, Verifier } from "./verify/verifier.js";
import { stepToSource } from "../steps/emit.js";
import { personRecording } from "./take-over.js";
import { createTools } from "./tools/index.js";
import { setPermissions } from "./tools/set-permissions.js";
import { planStepCount } from "./plan/step-count.js";
import type { Step } from "../steps/model.js";
import type { AgentOptions } from "./types.js";
import { installPlanGuard } from "./plan/guard.js";
import { PLAN_SEND_OPTIONS, sendOutcomeLine } from "./plan/send-question.js";
import { SendHold, withSendNotice } from "./send-hold.js";

/** The held requests of each run that asks before it sends (`forms: "ask"`), shared by its guard and its tools */
const holds = new WeakMap<StepRecorder, SendHold>();
function holdOf(steps: StepRecorder): SendHold {
  let hold = holds.get(steps);
  if (!hold) holds.set(steps, (hold = new SendHold()));
  return hold;
}

const REPLAY_TIMEOUT = 10000;

/** What `continueAt` is refused with when there is no existing test to continue */
export const CONTINUE_NEEDS_TEST =
  "continueAt needs an existing test to continue: give test, not create";

/** The first message in continue mode: what was replayed, what stays after the agent's steps, what to do */
function continueSection(steps: StepRecorder, earlier: boolean): string {
  const list = (items: readonly Step[], from: number) =>
    items.map((step, i) => `${from + i + 1}. ${stepToSource(step)}`).join("\n");
  const replayed =
    steps.before.length === 0
      ? "No steps were replayed: the test is continued from its start, and the browser is on the start page."
      : `The browser was brought to this state by replaying the first ${steps.before.length} steps of the test (secrets are only names):\n${list(steps.before, 0)}`;
  const later =
    steps.after.length === 0
      ? "The test has no steps after that point."
      : `The test already has these steps, which stay AFTER the ones you write; do not repeat what they cover:\n${list(steps.after, steps.before.length)}`;
  return `Continue mode: you are adding steps to the existing test "${steps.testName}". ${replayed}\n\n${later}\n\nYour steps are written right after the replayed ones. The goal is what to add.${earlier ? EARLIER : ""}`;
}

/** What continue mode says about the tools that reach the person's steps, when it has them */
const EARLIER =
  " When the goal needs steps earlier in the test, or one of the test's steps is wrong for it, call goBack to write before an earlier step, replaceStep to put the step you just did in place of the test's next step that no longer works, and removeStep for a step of the test that is not needed any more; checks are steps like the others. The person is asked before each change.";

/** Two tries at a step: the first, and one more when the test still fails */
const FIX_REPAIRS = 1;

/** The step to repair is code, in place of which the agent suggests code */
const fixesCode = (steps: StepRecorder): boolean =>
  steps.fixing?.kind === "custom";

/** The first message when a step of the test is repaired: which, what was replayed, what stays after it */
function fixSection(steps: StepRecorder, error: string | undefined): string {
  const n = steps.before.length + 1;
  return (
    `Repair mode: step ${n} of the existing test "${steps.testName}" fails, and you repair it: ${stepToSource(steps.fixing!)}\n` +
    (error ? `It failed with: ${maskText(error)}\n` : "") +
    `It was taken out of the test, and the browser was brought to where it starts by replaying the ${n - 1} steps before it.\n` +
    (steps.after.length === 0
      ? ""
      : `These steps come after it and stay:\n${steps.after.map((step, i) => `${n + i + 1}. ${stepToSource(step)}`).join("\n")}\n`) +
    (fixesCode(steps)
      ? "\nThe step is code, so this run is different: your only tools are snapshot, screenshot, suggestCode, removeStep and finish. You do nothing on the page yourself. Look at the page, then suggest code that does the same for the person who uses it, in the style of the code now: usually the same thing with elements found as they are now. " +
        "When the step is no part of the test (a stray or broken statement, such as a name that is not defined), suggest taking it out with removeStep instead. The person reads either and decides whether it runs. " +
        "When other code would not help, call finish with wrong, saying in the summary what you looked for and what the page has instead."
      : steps.fixing!.kind === "expect" || steps.fixing!.kind === "expectPage"
        ? "\nThe step is a check. Look at the page. When it looks right and only differs from what the check expects (the application changed on purpose, such as new wording or a new count), write the check again with expect, as the page is now. Add nothing else. " +
          "When the page looks broken (an error, missing content), write nothing and call finish with wrong app, saying in the summary what the check expects and what the page has instead."
        : "\nWrite the step that does the same for the person who uses the page: usually the same action on the element as it is now. Add nothing else, unless the page needs a step before it. " +
          "If the page cannot do it any more, or the application is wrong, write nothing and call finish with wrong, saying in the summary what you looked for and what the page has instead.")
  );
}

/** The run of `runAgent`: typed steps go into a spec file */
export const generateKind: RunKind<AgentOptions, StepRecorder> = {
  file: (options) => options.file,
  sink: (options, { baseURL, emit }) => {
    if (
      options.continueAt !== undefined &&
      (options.create !== undefined || options.test === undefined)
    )
      throw new Error(CONTINUE_NEEDS_TEST);
    if (options.fix && options.continueAt === undefined)
      throw new Error("fix needs continueAt: the step to repair");
    const recorder = new StepRecorder({
      at: options.continueAt,
      fix: Boolean(options.fix),
      file: options.file,
      create: options.create,
      test: options.test,
      baseURL,
      planFile: options.planFile,
      onStep: (event, code, source) =>
        emit({
          type: "step",
          event,
          ...(code !== undefined && { code }),
          source,
        }),
    });
    // A step that fails while replaying is fixed by the agent, which asks before it changes the person's step
    if (
      options.continueAt !== undefined &&
      options.verify &&
      options.earlierSteps &&
      !options.fix
    )
      allowReplayFix(recorder);
    return recorder;
  },
  test: (steps, options) =>
    options.create === undefined
      ? { file: steps.file, name: steps.testName }
      : undefined,
  placesPage: (steps) => hasCode(steps),
  fixtures: async (steps, { signal, emit, ...input }) => {
    if (!steps.continuing) return undefined;
    if (hasCode(steps))
      return runBefore(steps, { ...input, signal, emit }).catch(
        (error: unknown) => {
          throw cannotFix(steps, error);
        },
      );
    try {
      return await setUpPageFixtures({
        file: steps.file,
        testName: steps.testName,
        requested: steps.fixtureNames,
        ...input,
      });
    } catch (error) {
      throw cannotFix(
        steps,
        new ReplayError(
          maskText(error instanceof Error ? error.message : String(error)),
        ),
      );
    }
  },
  replay: async (
    steps,
    { page, browserName, variables, secret, fixtures, emit },
  ) => {
    if (!steps.continuing) return [];
    const inputs = Object.fromEntries(
      steps.inputs.map(({ name, default: value }) => [name, value]),
    );
    const replayed = steps.before;
    if (!hasCode(steps))
      await replaySteps(page, replayed, {
        timeout: REPLAY_TIMEOUT,
        browserName,
        variables,
        secret,
        inputs,
        ...(fixtures && { fixtures }),
        onStep: (n, total, text) => emit({ type: "replay", n, total, text }),
      }).catch((error: unknown) => {
        if (!startReplayFix(steps, error, replayed.length, emit))
          throw cannotFix(steps, error);
      });
    steps.takeOut();
    return replayed.flatMap((step) =>
      step.kind === "goto" && typeof step.url === "string" ? step.url : [],
    );
  },
  opened: (steps, url) => {
    if (steps.count === 0) steps.observe({ type: "goto", url });
  },
  tools: (context, steps, options, run) => {
    const tools = [
      ...createTools(
        Object.assign(context, { showPage: true }),
        planStepCount(options.plan),
      ),
      setPermissions(steps, run)(context),
    ];
    return options.forms === "ask"
      ? tools.map((tool) => withSendNotice(tool, holdOf(steps)))
      : tools;
  },
  guard: async (page, steps, run) => {
    if (run.options.forms !== "ask") return;
    const hold = holdOf(steps);
    await installPlanGuard(
      page,
      (outcome) => {
        hold.sendOutcome(outcome);
        run.emit({ type: "plan", text: sendOutcomeLine(outcome) });
      },
      {
        ask: (send) =>
          run.ask(
            `Send ${send.method} ${send.url}?`,
            [...PLAN_SEND_OPTIONS],
            send,
          ),
        label: () => hold.currentLabel,
        reason: () => hold.currentReason,
        track: (done) => hold.track(done),
      },
    );
  },
  verifier: (context, steps, options, input) => {
    if (!options.verify && !options.fix) return undefined;
    const { page } = input;
    const shared = {
      context,
      steps,
      ...(typeof options.verify === "object" &&
        options.verify.ask && {
          mayRun: () =>
            input.mayRun("The test is written. Run it to check that it works?"),
        }),
      run: (onLine: (line: number) => void) =>
        runWritten({
          run: input.run,
          file: steps.file,
          testName: steps.testName,
          browser: input.browserName,
          port: (options.port ?? DEFAULT_PORT) + 1,
          environment: input.environment,
          signal: input.signal,
          headless: options.headless ?? false,
          onLine,
        }),
    };
    if (fixesCode(steps))
      return new CodeFixer({ ...shared, approve: input.approve });
    return new Verifier({
      ...shared,
      ...(options.earlierSteps && {
        earlierSteps: { approveEdit: input.approveEdit },
      }),
      repairs:
        (typeof options.verify === "object"
          ? options.verify.repairs
          : undefined) ?? (options.fix ? FIX_REPAIRS : DEFAULT_REPAIRS),
      replay: async (written, onStep) => {
        if (input.again) return input.again();
        // The test starts as a new visitor; one that is continued may start from its fixtures' session instead
        if (!steps.continuing) {
          await page.context().clearCookies();
          await page
            .evaluate("localStorage.clear(), sessionStorage.clear(), null")
            .catch(() => undefined);
        }
        await replaySteps(page, written, {
          timeout: REPLAY_TIMEOUT,
          browserName: input.browserName,
          variables: input.variables,
          secret: input.secret,
          inputs: Object.fromEntries(
            steps.inputs.map(({ name, default: value }) => [name, value]),
          ),
          ...(input.fixtures && { fixtures: input.fixtures }),
          ...(onStep && { onStep }),
        });
      },
    });
  },
  prompt: (input, options, steps) =>
    buildSystemPrompt({
      ...input,
      ...(options.plan !== undefined && { hasPlan: true }),
      planSteps: planStepCount(options.plan),
      ...(!fixesCode(steps) && {
        permissions: true,
        ...(options.forms === "ask" && { asksBeforeSend: true }),
        ...(options.continueAt !== undefined && { hasContinue: true }),
        ...((options.verify || options.fix) && { verifies: true }),
      }),
    }),
  opening: (options, first, steps) => {
    const goal = `Goal: ${options.goal}\n\n`;
    const resume = steps.fixing
      ? `${fixSection(steps, typeof options.fix === "object" ? options.fix.error : undefined)}\n\n`
      : steps.continuing
        ? `${continueSection(steps, Boolean(options.verify && options.earlierSteps))}${replayFixSection(steps)}\n\n`
        : "";
    if (options.plan === undefined) return `${goal}${resume}${first}`;
    const questions = questionsSection(options.plan);
    return `${goal}${resume}Plan (written earlier by another agent; follow it, but check each step on the live page):\n${options.plan.trim()}\n\n${questions === "" ? "" : `${questions}\n\n`}${first}`;
  },
  replayLeft: (steps) => replayLeft(steps),
  ended: (steps, verdict) => {
    // A step that failed while replaying was not fixed: the test goes back to how it was before the run
    if (fixingReplay(steps)) return steps.putBack();
    // The person's steps the agent changed or took out stay so only when the test passed, or nobody could run it
    if (verdict?.status !== "passed" && verdict?.status !== "not-run")
      steps.putBackChanges();
    // Only a repair that is known to work, or that nobody could try, stays
    if (
      steps.fixing &&
      verdict?.status !== "passed" &&
      verdict?.status !== "not-run"
    )
      steps.putBack();
  },
  secrets: (steps) => resultSecrets(steps.events, []),
  person: ({ page, sink, snapshots, baseURL }) =>
    personRecording({
      page,
      steps: sink,
      snapshots,
      ...(baseURL !== undefined && { baseURL }),
    }),
};
