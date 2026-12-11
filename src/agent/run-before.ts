import { maskText } from "../config/mask.js";
import {
  runUpTo,
  RunUpToError,
  type RunUpToInput,
} from "../runner/run-up-to.js";
import { stepToSource } from "../steps/emit.js";
import type { StepRecorder } from "./recording.js";
import { ReplayError } from "./replay.js";
import type { PageSetup } from "./run-kind.js";
import { shortMessage } from "./tools/context.js";
import type { AgentEvent } from "./types.js";

/** Whether the steps before the agent's hold code, which only running the test itself can play */
export const hasCode = (steps: StepRecorder): boolean =>
  steps.continuing && steps.before.some(({ kind }) => kind === "custom");

/** Runs the test itself up to where the agent writes, on the agent's page */
export async function runBefore(
  steps: StepRecorder,
  input: Pick<
    RunUpToInput,
    "page" | "browser" | "browserName" | "run" | "signal"
  > & { emit(event: AgentEvent): void },
): Promise<PageSetup> {
  const run = async () => {
    const before = steps.upToOwn();
    try {
      return await runUpTo({
        ...input,
        file: steps.file,
        source: steps.source,
        testName: steps.testName,
        testIndex: steps.testIndex,
        at: before.length,
        onLine: (line) => {
          const n = steps.stepAt(line);
          if (n !== undefined && n <= before.length)
            input.emit({
              type: "replay",
              n,
              total: before.length,
              text: stepToSource(before[n - 1]!),
            });
        },
      });
    } catch (error) {
      const n =
        error instanceof RunUpToError ? steps.stepAt(error.line) : undefined;
      const text = shortMessage(error);
      throw new ReplayError(
        maskText(
          n === undefined
            ? text
            : `step ${n} (${stepToSource(before[n - 1]!)}) failed: ${text}`,
        ),
        n,
      );
    }
  };
  let held = await run();
  return {
    teardown: () => held.teardown(),
    again: async () => {
      const { signedIn } = held;
      await held.teardown();
      const { page } = input;
      // The test starts as a new visitor again, unless it starts from a saved session
      if (!signedIn) {
        await page.context().clearCookies();
        await page
          .evaluate("localStorage.clear(), sessionStorage.clear(), null")
          .catch(() => undefined);
      }
      await page.goto("about:blank");
      held = await run();
    },
  };
}
