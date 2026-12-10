import type { Step } from "../../steps/model.js";

/** What a check expects, whatever element it looks at: a repair may find the element another way */
function claimOf(step: Step): string | undefined {
  if (step.kind !== "expect" && step.kind !== "expectPage") return undefined;
  return JSON.stringify([step.kind, step.not ?? false, step.expectation]);
}

/** The checks of `before` that `now` has no equal of: what a repair took out, or made say something else */
export function missingChecks(
  before: readonly Step[],
  now: readonly Step[],
): Step[] {
  const left = now.flatMap((step) => claimOf(step) ?? []);
  return before.filter((step) => {
    const claim = claimOf(step);
    if (claim === undefined) return false;
    const at = left.indexOf(claim);
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
}
