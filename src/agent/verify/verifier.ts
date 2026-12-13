import { z } from "zod";
import { maskText } from "../../config/mask.js";
import { stepToSource } from "../../steps/emit.js";
import type { Step } from "../../steps/model.js";
import { PAGE_NOW } from "../prune-history.js";
import type { Checkpoint, StepRecorder } from "../recording.js";
import {
  defineTool,
  shortMessage,
  type AgentTool,
  type ToolContext,
  type ToolResult,
} from "../tools/context.js";
import type { AgentVerdict, StepEditQuestion } from "../types.js";
import { missingChecks } from "./checks.js";
import { earlierStepTools } from "./earlier-steps.js";
import type { WrittenRun } from "./run-written.js";

/** How often the agent may repair the test when nothing else is said */
export const DEFAULT_REPAIRS = 2;

export interface VerifierInput {
  context: ToolContext;
  steps: StepRecorder;
  /**
   * Continuing a test: the agent may reach the person's steps too (`AgentOptions.earlierSteps`), and asks the person
   * before it takes one out
   */
  earlierSteps?: { approveEdit(question: StepEditQuestion): Promise<boolean> };
  /** How often the agent may repair the test */
  repairs: number;
  /** Runs the test as it is in the spec now */
  run(onLine: (line: number) => void): Promise<WrittenRun>;
  /** Asks whether the test may be run at all; undefined when it needs no yes */
  mayRun?(): Promise<boolean>;
  /** Plays the steps on the agent's page, from a visitor's first visit when the test starts from one */
  replay(steps: readonly Step[]): Promise<void>;
}

/**
 * Runs the test the agent wrote before its run may end, and gives a failure back to it to repair. The model cannot
 * make a failing test pass by asking less of the application: a check that was in the test when it first failed has
 * to be there still, word for word, or the run does not finish.
 */
export class Verifier {
  /** How it went so far; undefined until the test ran */
  public verdict: AgentVerdict | undefined;
  private runs = 0;
  /** The spec and its steps when the test failed last, and the checks it had when it failed first */
  private failed:
    { at: Checkpoint; checks: readonly Step[]; error: string } | undefined;

  constructor(private readonly input: VerifierInput) {}

  /**
   * `tools` with a `finish` that runs the test first, and `rewind` to repair it. Continuing a test, also `goBack`,
   * `replaceStep` and `removeStep` for the person's steps
   */
  public wrap(tools: readonly AgentTool[]): AgentTool[] {
    const { context, steps } = this.input;
    const earlier =
      this.input.earlierSteps && steps.continuing && !steps.fixing
        ? earlierStepTools(context, steps, {
            replay: this.input.replay,
            approveEdit: this.input.earlierSteps.approveEdit,
          })
        : [];
    return tools.flatMap((tool) =>
      tool.name === "finish"
        ? [...earlier, this.rewindTool(context), this.finishTool(context)]
        : [tool],
    );
  }

  /** The run ended in the middle of a repair: the test goes back to how it was when it ran */
  public restore(): void {
    if (this.failed && this.verdict?.status === "failed")
      this.input.steps.restore(this.failed.at);
  }

  private finishTool(context: ToolContext): AgentTool {
    return defineTool({
      name: "finish",
      description:
        "End the run when the test does what was asked, or when you cannot go on. The test is run once in a fresh browser " +
        "first; when it fails you get the error and repair the test. Say in the summary what the test covers, and " +
        "anything the person must do (secrets to set, steps to review), in at most 250 characters. Markdown: **bold** for what the person must do, `code` for names and values.",
      inputSchema: z.object({
        summary: z.string().min(1),
        wrong: z
          .enum(["app", "check"])
          .optional()
          .describe(
            "Only after the test failed, when repairing a step is not the answer: app, the application does the wrong thing; check, a check you wrote expects the wrong thing. The person decides what to do",
          ),
      }),
      execute: ({ summary, wrong }) => this.finish(summary, wrong),
    })(context);
  }

  private async finish(
    summary: string,
    wrong: "app" | "check" | undefined,
  ): Promise<ToolResult> {
    const { context, steps, repairs } = this.input;
    const done = (): ToolResult => {
      context.finish(summary);
      return { ok: true, message: "Finished." };
    };
    if (steps.fixing && steps.written().length === 0) {
      if (!wrong)
        return {
          ok: false,
          error:
            "finish(): you have not written the step again. Write it, or call finish with wrong when the page cannot do it any more.",
        };
      this.verdict = {
        ...(this.verdict ?? { repairs: 0, step: steps.first + 1 }),
        status: wrong === "app" ? "app" : "failed",
      };
      return done();
    }
    if (steps.count === 0) return done();
    if (this.failed) {
      const missing = missingChecks(this.failed.checks, steps.written());
      if (missing.length > 0)
        return {
          ok: false,
          error: `finish(): the test no longer has ${missing.length === 1 ? "this check" : "these checks"}: ${missing.map(stepToSource).join(" ")} A failing check may have found a bug, so it is never removed or changed: write it again, and then, if it is wrong or the application is, call finish with wrong.`,
        };
      if (wrong) {
        this.verdict = {
          ...this.verdict!,
          status: wrong === "app" ? "app" : "failed",
        };
        return done();
      }
    }
    if (this.runs === 0 && (await this.input.mayRun?.()) === false) {
      this.verdict = { status: "not-run", repairs: 0 };
      return done();
    }
    this.runs++;
    const of = repairs + 1;
    const told = { type: "verify" as const, run: this.runs, of };
    context.emit({ ...told, state: "running" });
    const result = await this.input.run((line) => {
      const step = steps.stepAt(line);
      if (step !== undefined) context.emit({ ...told, state: "running", step });
    });
    const repaired = this.runs - 1;
    if (result.status !== "failed") {
      this.verdict = {
        status: result.status,
        repairs: repaired,
        ...(result.status === "not-run" && { error: maskText(result.error) }),
      };
      context.emit({
        ...told,
        state: result.status,
        ...(result.status === "not-run" && { error: result.error }),
      });
      return done();
    }
    const step = steps.stepAt(result.line);
    const error = maskText(shortMessage(result.error));
    this.verdict = {
      status: "failed",
      repairs: repaired,
      error,
      ...(step !== undefined && { step }),
    };
    this.failed = {
      at: steps.checkpoint(),
      checks: this.failed?.checks ?? steps.written(),
      error,
    };
    context.emit({
      ...told,
      state: "failed",
      error,
      ...(step !== undefined && { step }),
    });
    if (this.runs >= of) return done();
    const statement =
      step === undefined ? "" : ` (${stepToSource(steps.all()[step - 1]!)})`;
    const left = of - this.runs;
    return {
      ok: false,
      error:
        `finish(): the test was run in a fresh browser and failed${step === undefined ? "" : ` at step ${step}${statement}`}: ${error}\n\n` +
        `Find out which it is. The test is wrong (a step is missing, or an element is found the wrong way): call rewind with the step to write again from, do it differently, then finish. ` +
        `The application is wrong, or a check you wrote is: call finish with wrong. You may repair ${left === 1 ? "once more" : `${left} more times`}, and never by removing or changing a check.` +
        (result.page === undefined
          ? ""
          : `\n\nThe page when it failed:\n\n${maskText(result.page)}`),
    };
  }

  private rewindTool(context: ToolContext): AgentTool {
    return defineTool({
      name: "rewind",
      description:
        "Repair the test after finish said it failed: takes step `step` and all after it out of the test, and brings " +
        "the browser to where that step starts by playing the ones before it. Then write the steps again.",
      inputSchema: z.object({
        step: z
          .number()
          .int()
          .min(1)
          .describe("The number of the first step to write again"),
      }),
      execute: ({ step }) => this.rewind(step),
    })(context);
  }

  private async rewind(step: number): Promise<ToolResult> {
    const { steps, context } = this.input;
    if (!this.failed)
      return {
        ok: false,
        error:
          "rewind(): only after finish said the test failed; use undo for your last steps",
      };
    if (step <= steps.floor || step > steps.count)
      return {
        ok: false,
        error: `rewind(): there is no step ${step} of yours to take out; those are ${steps.floor + 1} to ${steps.count}`,
      };
    steps.undo(steps.count - step + 1);
    try {
      await this.input.replay(steps.upToOwn());
    } catch (error) {
      return {
        ok: false,
        error: `rewind(): the steps from ${step} on are out of the test, but playing the ones before it failed: ${shortMessage(error)}. Rewind to that step.`,
      };
    }
    const { text } = await context.snapshots.take();
    return {
      ok: true,
      message: `Took the steps from ${step} on out of the test and played the ${step - 1} before it.${PAGE_NOW}${text}`,
    };
  }
}
