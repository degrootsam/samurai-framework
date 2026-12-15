import { startPlan } from "./plan/run.js";
import { startAgent } from "./run.js";
import type {
  AgentOptions,
  AgentSession,
  PlanOptions,
  PlanSession,
} from "./types.js";

export { CONTINUE_NEEDS_TEST } from "./generate-kind.js";
export { DEFAULT_LIMITS, resolveLimits, type AgentLimits } from "./limits.js";
export {
  explainFailure,
  type ExplainOptions,
  type ExplainResult,
  type FailedTest,
  type FailureExplanation,
} from "./explain.js";
export { assertModelObject, type AgentModel } from "./model.js";
export {
  checkVision,
  type CheckVisionOptions,
  type VisionCheck,
} from "./vision-check.js";
export { splitFrontMatter } from "./plan/front-matter.js";
export {
  formatPlan,
  MAX_PLAN_BYTES,
  parsePlan,
  type ParsedPlan,
  type PlanDocument,
  type PlanQuestion,
} from "./plan/plan-file.js";
export {
  defaultPlanFile,
  defaultSpecFile,
  listPlans,
} from "./plan/plan-path.js";
export {
  PLAN_DECLINE,
  PLAN_SEND,
  PLAN_SEND_OPTIONS,
  type PlanSendOutcome,
  type PlanSendQuestion,
} from "./plan/send-question.js";
export { readPlan } from "./plan/read-plan.js";
export {
  defaultModelSpec,
  ModelSetupError,
  modelFromSpec,
} from "./providers.js";
export type { ModelRefusal } from "./refusal.js";
export type {
  AgentEndReason,
  AgentEvent,
  AgentOptions,
  AgentResult,
  AgentSession,
  AgentVerdict,
  CodeSuggestion,
  LiveActedEvent,
  LiveFrameEvent,
  LiveViewOptions,
  NarrationEvent,
  PersonButton,
  PersonInput,
  PlanStepEvent,
  PermissionsChange,
  PermissionsQuestion,
  PlanOptions,
  PlanResult,
  PlanSession,
} from "./types.js";
/**
 * True in a framework whose sessions take the person's input (`session.input()`, `chooseFiles()`): an app that
 * loads the project's own copy of the framework can tell before it starts a headless run that the person can drive it
 */
export const PERSON_INPUT = true;

/**
 * True in a framework whose runs take `secretSites` and `rememberSecretSites`: an app that loads a project's own copy
 * of the framework can tell whether a secret's sites are honoured and whether the run may emit `secretSite` events
 */
export const SECRET_SITES = true;

/**
 * Starts the agent on a goal. The model is an AI SDK model object; the run opens a browser, writes typed steps
 * into the spec file as they succeed, and ends with an `ended` event whatever happens. Throws at once for a model
 * that is a string. Needs the optional packages `ai` and `zod`. With `plan` (the text of a plan from `runPlan`)
 * the agent follows that plan, checking each step on the live page.
 */
export function runAgent(options: AgentOptions): AgentSession {
  return startAgent(options);
}

/**
 * Starts the planning agent on a goal: it explores the page and writes a Markdown plan into `out`, a step at a
 * time, for `runAgent`'s `plan` option. A request that is not a GET (a form submit) is held and the person is
 * asked first, through a `question` event with `send`; with no one to ask it is stopped. Same
 * events and `ended` event as `runAgent`, plus `plan-step`. Needs the optional packages `ai` and `zod`.
 */
export function runPlan(options: PlanOptions): PlanSession {
  return startPlan(options);
}
