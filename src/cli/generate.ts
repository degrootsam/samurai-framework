import { existsSync } from "node:fs";
import type { AgentResult } from "../agent/index.js";
import {
  endingOf,
  followRun,
  goalOf,
  prepareAgentRun,
  type AgentCommandDeps,
  type AgentEntry,
} from "./agent-run.js";
import type { ParsedCommandLine } from "./parse.js";
import { testOf } from "./args.js";
import type { CommandValues } from "./flags.js";
import type { Io } from "./io.js";

export type GenerateDeps = AgentCommandDeps;

/** A title of a test is at most this long when it is the goal */
const TITLE_LENGTH = 80;

/** `samurai generate "<goal>"`, or `samurai generate <plan.md>`: lets the AI agent write a test and prints what it does. Returns the exit code */
export async function generateCommand(
  parsed: ParsedCommandLine,
  io: Io,
  deps: GenerateDeps = {},
): Promise<number> {
  const { values, positionals } = parsed;
  const [typed] = positionals;
  const planTyped = typed?.endsWith(".md") ? typed : undefined;
  if (planTyped !== undefined && values.plan !== undefined)
    throw new Error("Give the plan or --plan, not both");
  const planFile = values.plan ?? planTyped;
  const typedGoal = planTyped === undefined ? typed : undefined;
  const goal =
    planFile === undefined ? await goalOf(typedGoal, parsed, io) : typedGoal;
  const files = values.file ?? [];
  if (files.length > 1) throw new Error("Give one --file <spec>");
  const test = values.test === undefined ? undefined : testOf(values.test);
  if (test !== undefined && files.length === 0)
    throw new Error("--test: give the --file <spec> the test is in");
  const continueAt = parseContinueAt(values);

  const { agent, model, options } = await prepareAgentRun(
    parsed,
    io,
    deps,
    "generate",
  );
  if (
    continueAt !== undefined &&
    (test === undefined || values.new !== undefined)
  )
    throw new Error(agent.CONTINUE_NEEDS_TEST);
  const plan =
    planFile === undefined ? undefined : readPlanFlag(agent, planFile);
  const about = goal ?? planGoal(agent, plan!, planFile!);
  const file = files[0] ?? (await agent.defaultSpecFile(values.new ?? about));
  if (files.length === 0 && values.json !== true)
    io.out(`The test will be written to ${file}\n`);
  // A file that is not there yet gets a test named after the goal
  const create =
    values.new ??
    (test === undefined && !existsSync(file) ? titleOf(about) : undefined);
  const session = agent.runAgent({
    ...options,
    model,
    goal: about,
    file,
    verify: values["no-verify"] !== true,
    ...(test !== undefined && { test }),
    ...(continueAt !== undefined && { continueAt }),
    ...(create !== undefined && { create }),
    ...(plan !== undefined && { plan, planFile: planFile! }),
  });
  return followRun(session, io, values.json === true, (result) =>
    summarise(io, result),
  );
}

function titleOf(goal: string): string {
  const line = goal.replace(/\s+/g, " ").trim();
  return line.length > TITLE_LENGTH
    ? `${line.slice(0, TITLE_LENGTH - 1).trim()}…`
    : line;
}

/** The goal a plan file states */
function planGoal(
  agent: Pick<AgentEntry, "parsePlan">,
  plan: string,
  file: string,
): string {
  const { goal, title } = agent.parsePlan(plan);
  const found = goal.trim() || title.trim();
  if (found === "")
    throw new Error(
      `${file} has no "Goal:" line; give the goal: samurai generate "<goal>" --plan ${file}`,
    );
  return found;
}

/** `--at <n>` (or `--continue-at`): a whole number from 0, how many steps are replayed before the agent starts */
function parseContinueAt(values: CommandValues): number | undefined {
  const flag = values["continue-at"] !== undefined ? "continue-at" : "at";
  const raw = values[flag];
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw))
    throw new Error(`--${flag} must be a whole number from 0, got "${raw}"`);
  return Number(raw);
}

/** The text of `--plan <file>`; a file that cannot be used is a usage error that names it */
function readPlanFlag(
  agent: { readPlan(file: string): string },
  file: string,
): string {
  try {
    return agent.readPlan(file);
  } catch (error) {
    throw new Error(
      `--plan: ${(error as Error).message.replace(/^readPlan\(\): /, "")}`,
    );
  }
}

/** What running the test showed, in a sentence; undefined when it was not run */
function verdictLine({ verdict }: AgentResult): string | undefined {
  if (!verdict) return undefined;
  const repaired =
    verdict.repairs === 0
      ? ""
      : `, after ${verdict.repairs === 1 ? "1 repair" : `${verdict.repairs} repairs`}`;
  const where = verdict.step === undefined ? "" : ` at step ${verdict.step}`;
  switch (verdict.status) {
    case "passed":
      return `The test was run and passes${repaired}.`;
    case "not-run":
      return `The test could not be run: ${verdict.error ?? "unknown error"}`;
    case "app":
      return `The test fails${where}, and the agent thinks the application is wrong: ${verdict.error ?? ""}`;
    case "check":
      return `The test fails${where}, and the agent thinks a check it wrote is wrong: ${verdict.error ?? ""}`;
    case "failed":
      return `The test still fails${where}${repaired}: ${verdict.error ?? ""}`;
  }
}

function summarise(io: Io, result: AgentResult): void {
  const base = `"${result.test}" has ${result.steps} ${result.steps === 1 ? "step" : "steps"} in ${result.file}.`;
  if (result.reason === "error")
    io.err(`\nThe run failed: ${result.error ?? "unknown error"}\n${base}\n`);
  else
    io.out(
      `\n${endingOf(result.reason)} ${base}\n${result.summary ? `${result.summary}\n` : ""}`,
    );
  if (result.secrets.length > 0)
    io.out(
      `Set ${result.secrets.map((name) => `SAMURAI_SECRET_${name}`).join(", ")} (environment variable or .env.<environment>) before running it.\n`,
    );
  const ran = verdictLine(result);
  if (ran) io.out(`${ran}\n`);
  io.out(
    `${result.tokens} tokens used. Review the steps${ran ? "" : " before you run the test"}.\n`,
  );
}
