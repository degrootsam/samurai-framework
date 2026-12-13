import { z } from "zod";
import { stepToSource } from "../../steps/emit.js";
import type { Step } from "../../steps/model.js";
import { PAGE_NOW } from "../prune-history.js";
import type { StepRecorder } from "../recording.js";
import type { StepRemoval } from "../types.js";
import {
  defineTool,
  shortMessage,
  type AgentTool,
  type ToolContext,
} from "../tools/context.js";

/**
 * Continue mode: the tools that reach the person's steps. `goBack` lets the agent write before an earlier step of
 * theirs, `removeStep` takes one of theirs out, and only after the person said yes to it, every time. A check, an output,
 * a screenshot or code of theirs is never taken out.
 */
export function earlierStepTools(
  context: ToolContext,
  steps: StepRecorder,
  {
    replay,
    approveRemoval,
  }: {
    replay: (steps: readonly Step[]) => Promise<void>;
    /** Shows the person the step and asks whether it may go */
    approveRemoval: (removal: StepRemoval) => Promise<boolean>;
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
  const removeStep = defineTool({
    name: "removeStep",
    description:
      "Take one of the test's steps after yours out of it, when it is wrong or in the way: write the step it should " +
      "be in its place first. A check, an output, a screenshot or code is never taken out. The person is asked first, " +
      "every time, and gets the steps you took out back when the test does not pass at the end.",
    inputSchema: z.object({
      step: z.number().int().min(1).describe("The number of the step"),
      why: z
        .string()
        .min(1)
        .max(200)
        .describe(
          "One sentence for the person: why the step is wrong or in the way",
        ),
    }),
    execute: async ({ step, why }) => {
      const found = steps.removable(step);
      if ("problem" in found)
        return { ok: false, error: `removeStep(): ${found.problem}` };
      const before = stepToSource(found.step);
      if (!(await approveRemoval({ step, before, why })))
        return {
          ok: false,
          error: `removeStep(): the person kept step ${step} (${before}); leave it in the test`,
        };
      const problem = steps.removeLater(step);
      return problem
        ? { ok: false, error: `removeStep(): ${problem}` }
        : { ok: true, message: `Took step ${step} out of the test.` };
    },
  });
  return [goBack(context), removeStep(context)];
}
