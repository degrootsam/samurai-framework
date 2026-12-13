import { z } from "zod";
import { stepToSource } from "../../steps/emit.js";
import type { Step } from "../../steps/model.js";
import { PAGE_NOW } from "../prune-history.js";
import type { StepRecorder } from "../recording.js";
import {
  defineTool,
  shortMessage,
  type AgentTool,
  type ToolContext,
} from "../tools/context.js";

/**
 * Continue mode: the tools that reach the person's steps. `goBack` lets the agent write before an earlier step of
 * theirs, `removeStep` takes one of theirs out. A check, an output, a screenshot or code of theirs is never taken out.
 */
export function earlierStepTools(
  context: ToolContext,
  steps: StepRecorder,
  replay: (steps: readonly Step[]) => Promise<void>,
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
      "be in its place first. A check, an output, a screenshot or code is never taken out. The person sees every step " +
      "you took out, and gets them back when the test does not pass at the end.",
    inputSchema: z.object({
      step: z.number().int().min(1).describe("The number of the step"),
    }),
    execute: async ({ step }) => {
      const problem = steps.removeLater(step);
      return problem
        ? { ok: false, error: `removeStep(): ${problem}` }
        : { ok: true, message: `Took step ${step} out of the test.` };
    },
  });
  return [goBack(context), removeStep(context)];
}
