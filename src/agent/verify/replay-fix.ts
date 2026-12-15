import { maskText } from "../../config/mask.js";
import type { Step } from "../../steps/model.js";
import type { StepRecorder } from "../recording.js";
import { ReplayError } from "../replay.js";
import type { AgentEvent } from "../types.js";

/** A step of the person's that failed while their steps were replayed, which the agent fixes before it continues */
interface ReplayFix {
  /** Its 1-based number when it failed */
  n: number;
  /** The step itself, as the edit that changes or takes it out names it */
  step: Step;
  /** The replay's error, secrets masked */
  message: string;
  /** How many of the test's steps the agent continues after once the replay passes, and the test's length then */
  resumeAt: number;
  total: number;
  /** The agent may not fix it (custom code, an output): it can only end the run */
  unfixable?: boolean;
  /** The person kept their step */
  kept?: boolean;
}

/** Plays steps on the agent's page from the start, telling the person each one */
type Replay = (
  steps: readonly Step[],
  onStep?: (n: number, total: number, text: string) => void,
) => Promise<void>;

const allowed = new WeakSet<StepRecorder>();
const fixes = new WeakMap<StepRecorder, ReplayFix>();

/** The run ended with a step that failed while replaying still not fixed: the test is as it was before the run */
export class ReplayFixError extends ReplayError {
  constructor(
    message: string,
    step: number | undefined,
    readonly tried: "kept" | "failed",
  ) {
    super(message, step);
  }
}

/** Continue mode with `verify` and `earlierSteps`: a step that fails while replaying is fixed instead of ending the run */
export function allowReplayFix(steps: StepRecorder): void {
  allowed.add(steps);
}

/** Whether the agent has a step that failed while replaying to fix still */
export const fixingReplay = (steps: StepRecorder): boolean => fixes.has(steps);

/**
 * The replay failed with `error`: when the agent may try to fix the step, the agent writes before it from now on and
 * the person is told. Returns false when the run cannot go on (the error is not a failed step, or fixing is off)
 */
export function startReplayFix(
  steps: StepRecorder,
  error: unknown,
  resumeAt: number,
  emit: (event: AgentEvent) => void,
): boolean {
  if (!allowed.has(steps) || !(error instanceof ReplayError)) return false;
  const n = error.step;
  if (n === undefined || n > resumeAt || !fixable(steps.all()[n - 1]))
    return false;
  steps.moveTo(n - 1);
  fixes.set(steps, {
    n,
    step: steps.after[0]!,
    message: error.message,
    resumeAt,
    total: steps.total,
  });
  emit({ type: "continue-at", at: n - 1 });
  emit({
    type: "replay-fix",
    step: n,
    error: error.reason ?? error.message,
    continueAt: resumeAt,
  });
  return true;
}

/** Whether the agent may put a step of its own in place of `step`: not code, an output or a screenshot */
const fixable = (step: Step | undefined) =>
  step !== undefined &&
  !["custom", "saveOutput", "screenshot"].includes(step.kind);

/**
 * The replay failed with `error` where the agent may not fix it (custom code, a fixture, a screenshot): when fixing is
 * on, the run ends saying the agent could not fix it, else as before
 */
export function cannotFix(steps: StepRecorder, error: unknown): unknown {
  return allowed.has(steps) &&
    error instanceof ReplayError &&
    !(error instanceof ReplayFixError)
    ? new ReplayFixError(error.message, error.step, "failed")
    : error;
}

/** What the agent is told first about the step to fix, or "" */
export function replayFixSection(steps: StepRecorder): string {
  const fix = fixes.get(steps);
  if (!fix) return "";
  return (
    `\n\nFirst: step ${fix.n} of the test failed while it was replayed, so the browser is where that step starts. ${fix.message}\n` +
    (fix.unfixable
      ? "It is not a step you may change. Call finish, saying in the summary why the step fails."
      : `Fix it before anything else: do what it does the right way on the page as it is now (usually the same action on the element as it is now; a check written again as the page is now), then call replaceStep with the number the step has then. When it is not needed any more, call removeStep instead. The person is asked first. ` +
        `Once it is fixed, the test's steps are replayed up to step ${fix.resumeAt} and you continue after it, with the goal. When you cannot fix it, or the application is wrong, call finish and say why in the summary.`)
  );
}

/** The person kept `step` (the agent asked to change or take it out): when it is the one to fix, the run ends */
export function keptStep(steps: StepRecorder, step: Step): boolean {
  const fix = fixes.get(steps);
  if (fix?.step !== step) return false;
  fix.kept = true;
  return true;
}

/**
 * After the agent changed or took out `step`: when it was the one to fix, replays the test up to where the agent
 * continues and moves it there. Returns what the agent is told
 */
export async function afterFix(
  steps: StepRecorder,
  step: Step,
  replay: Replay,
  emit: (event: AgentEvent) => void,
): Promise<string> {
  const fix = fixes.get(steps);
  if (fix?.step !== step) return "";
  fixes.delete(steps);
  const resumeAt = fix.resumeAt + steps.total - fix.total;
  try {
    await replay(steps.all().slice(0, resumeAt), (n, total, text) =>
      emit({ type: "replay", n, total, text }),
    );
  } catch (error) {
    if (startReplayFix(steps, error, resumeAt, emit))
      return replayFixSection(steps).replace("First: ", "Then ");
    const message = maskText(
      error instanceof Error ? error.message : String(error),
    );
    const n = error instanceof ReplayError ? error.step : undefined;
    fixes.set(steps, { ...fix, n: n ?? fix.n, message, unfixable: true });
    return ` Replaying the test's steps failed: ${message}. Call finish, saying in the summary what failed.`;
  }
  steps.moveTo(resumeAt);
  emit({ type: "continue-at", at: resumeAt });
  return ` The test's steps were replayed up to step ${resumeAt}: you continue after it now, with the goal.`;
}

/** The error the run ends with when the agent finished with a step still to fix, else undefined */
export function replayLeft(steps: StepRecorder): ReplayFixError | undefined {
  const fix = fixes.get(steps);
  return (
    fix && new ReplayFixError(fix.message, fix.n, fix.kept ? "kept" : "failed")
  );
}
