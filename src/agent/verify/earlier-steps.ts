import { z } from "zod";
import { stepToSource } from "../../steps/emit.js";
import type { Step } from "../../steps/model.js";
import { PAGE_NOW } from "../prune-history.js";
import type { StepRecorder } from "../recording.js";
import type { StepEditQuestion } from "../types.js";
import { afterFix, keptStep } from "./replay-fix.js";
import {
  defineTool,
  shortMessage,
  type AgentTool,
  type ToolContext,
  type ToolResult,
} from "../tools/context.js";

/**
 * Continue mode: the tools that reach the person's steps. `goBack` lets the agent write before an earlier step of
 * theirs; `removeStep` takes one of theirs out and `replaceStep` puts the agent's last step in its place, each only
 * after the person said yes to it, every time. An output, a screenshot or code of theirs is never taken out.
 */
export function earlierStepTools(
  context: ToolContext,
  steps: StepRecorder,
  {
    replay,
    approveEdit,
  }: {
    replay: (
      steps: readonly Step[],
      onStep?: (n: number, total: number, text: string) => void,
    ) => Promise<void>;
    /** Shows the person the step and asks whether it may go */
    approveEdit: (question: StepEditQuestion) => Promise<boolean>;
  },
): AgentTool[] {
  const goBack = defineTool({
    name: "goBack",
    description:
      "Write your steps before an earlier step of the test instead of where you were started: plays the steps before " +
      "it again, and keeps that step and all after it, after yours. Only while you have written no steps (undo them first).",
    inputSchema: z.object({
      step: z
        .number()
        .int()
        .min(1)
        .describe("The number of the step to write yours before"),
    }),
    execute: async ({ step }) => {
      const problem = steps.goBack(step);
      if (problem) return { ok: false, error: `goBack(): ${problem}` };
      context.emit({ type: "continue-at", at: step - 1 });
      try {
        await replay(steps.upToOwn());
      } catch (error) {
        return {
          ok: false,
          error: `goBack(): playing steps 1 to ${step - 1} failed: ${shortMessage(error)}`,
        };
      }
      const { text } = await context.snapshots.take();
      return {
        ok: true,
        message: `Played steps 1 to ${step - 1}. Your steps now go before step ${step} (${stepToSource(steps.after[0]!)}), which stays after them with the rest.${PAGE_NOW}${text}`,
      };
    },
  });
  const why = z
    .string()
    .min(1)
    .max(200)
    .describe("One sentence for the person: what is wrong with their step");
  const removeStep = defineTool({
    name: "removeStep",
    description:
      "Take one of the test's steps after yours out of it, when it is not needed any more (to change one, use " +
      "replaceStep). A check may be taken out when it no longer fits the test; an output, a screenshot or code is never taken out. The person is asked first, every " +
      "time, and gets the step back when the test does not pass at the end.",
    inputSchema: z.object({
      step: z.number().int().min(1).describe("The number of the step"),
      why,
    }),
    execute: async ({ step, why }) => {
      const found = steps.removable(step);
      if ("problem" in found)
        return { ok: false, error: `removeStep(): ${found.problem}` };
      const before = stepToSource(found.step);
      if (!(await approveEdit({ step, before, why }))) {
        if (keptStep(steps, found.step)) return endsRun(context, step);
        return {
          ok: false,
          error: `removeStep(): the person kept step ${step} (${before}); leave it in the test`,
        };
      }
      const problem = steps.removeLater(step, why);
      if (problem) return { ok: false, error: `removeStep(): ${problem}` };
      context.emit({
        type: "step-edit",
        edit: steps.changes[steps.changes.length - 1]!,
      });
      const more = await afterFix(steps, found.step, replay, context.emit);
      return { ok: true, message: `Took step ${step} out of the test.${more}` };
    },
  });
  const replaceStep = defineTool({
    name: "replaceStep",
    description:
      "Replace the test's step right after your last step with that last step of yours, when the test's step no longer " +
      "works: do the step the right way on the page first, then call this. A check is replaced the same way: write the check as the page is now first. An output, a " +
      "screenshot or code is never replaced. The person is asked first, every time: without their yes your step is taken out and theirs " +
      "stays. Your next steps go after the replaced step, and they get their step back when the test does not pass.",
    inputSchema: z.object({
      step: z
        .number()
        .int()
        .min(1)
        .describe("The number of the test's step, right after yours"),
      why,
    }),
    execute: async ({ step, why }) => {
      const found = steps.changeable(step);
      if ("problem" in found)
        return { ok: false, error: `replaceStep(): ${found.problem}` };
      const before = stepToSource(found.before);
      const after = stepToSource(found.after);
      // Without the agent's step the person's has its own number again, and keeps it when it is changed
      steps.holdLast();
      if (!(await approveEdit({ step: step - 1, before, after, why }))) {
        steps.dropHeld();
        if (keptStep(steps, found.before)) return endsRun(context, step - 1);
        return {
          ok: false,
          error: `replaceStep(): the person kept step ${step - 1} (${before}), and your step (${after}) is out of the test; go on without this change`,
        };
      }
      steps.replaceNext(found.after, why);
      context.emit({
        type: "step-edit",
        edit: steps.changes[steps.changes.length - 1]!,
      });
      const more = await afterFix(steps, found.before, replay, context.emit);
      return {
        ok: true,
        message: `Step ${step - 1} is now ${after}. Your next steps go after it.${more}`,
      };
    },
  });
  return [goBack(context), removeStep(context), replaceStep(context)];
}

/** The person kept the step that failed while replaying: the run cannot go past it, so it ends */
function endsRun(context: ToolContext, step: number): ToolResult {
  context.finish(`The person kept step ${step}.`);
  return {
    ok: false,
    error: `the person kept step ${step}, which fails while replaying, so the run ends here. Call nothing more.`,
  };
}
