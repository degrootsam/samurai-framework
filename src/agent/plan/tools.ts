import { z } from "zod";
import { act } from "../tools/act.js";
import {
  defineTool,
  hasVariables,
  type AgentTool,
  type ToolContext,
  type ToolResult,
} from "../tools/context.js";
import { finish } from "../tools/finish.js";
import { navigate } from "../tools/navigate.js";
import { snapshot } from "../tools/snapshot.js";
import { useSecret } from "../tools/use-secret.js";
import { useVariable } from "../tools/use-variable.js";
import type { PlanRecorder } from "./recorder.js";

/** What the planner's tools share: the run's tools context and the plan */
interface PlanToolContext extends ToolContext {
  plan: PlanRecorder;
}

const step = defineTool({
  name: "step",
  description:
    "Write one step into the plan, after you did it on the live page with act or navigate. Say what to do the way " +
    'snapshot names it (role and name, for example: Click "Create account" (button)), and in expect what showed ' +
    "afterwards. It is refused when every act or navigate so far is already a step. One step per thing done.",
  inputSchema: z.object({
    text: z.string().min(1).max(600),
    expect: z.string().min(1).max(400).optional(),
  }),
  async execute({ text, expect }, context: PlanToolContext) {
    const n = context.plan.addStep(text, expect);
    return { ok: true, message: `Step ${n} written to the plan.` };
  },
});

const seen = defineTool({
  name: "seen",
  description:
    "Note something about the page that a test writer needs and that is not a step: headings, forms and their " +
    "fields, validation messages, what changed. One short line.",
  inputSchema: z.object({ text: z.string().min(1).max(600) }),
  async execute({ text }, context: PlanToolContext) {
    context.plan.seen(text);
    return { ok: true, message: "Noted under 'Seen on the page'." };
  },
});

const notDone = defineTool({
  name: "notDone",
  description:
    "Note something you did not do or could not see: a step you did not take, a state you could not reach, " +
    "a request the person did not allow. The test writer will check these first.",
  inputSchema: z.object({ text: z.string().min(1).max(600) }),
  async execute({ text }, context: PlanToolContext) {
    context.plan.notDone(text);
    return { ok: true, message: "Noted under 'Not done'." };
  },
});

/** The answer as it may stand in a file: a secret that was typed into it is its name */
function withoutSecrets(
  answer: string,
  { secrets }: Pick<ToolContext, "secrets">,
): string {
  return secrets.allowed.reduce((text, name) => {
    const value = secrets.get(name);
    return value ? text.replaceAll(value, `secrets.${name}`) : text;
  }, answer);
}

const question = defineTool({
  name: "question",
  description:
    "Ask the person a question and wait for the answer; both are also kept in the plan under 'Open questions'. " +
    "Use it for what you do not know (a value, a choice, permission). Do not guess; ask.",
  inputSchema: z.object({
    question: z.string().min(1),
    options: z.array(z.string().min(1)).max(8).optional(),
  }),
  async execute({ question: text, options }, context: PlanToolContext) {
    context.plan.question(text);
    const answer = await context.ask(text, options);
    context.plan.answer(text, withoutSecrets(answer, context));
    return { ok: true, message: `The person answered: ${answer}` };
  },
});

/** A click or a key can submit a form; the request reaches the guard a moment after the action returns (Chrome) */
const SUBMIT_SETTLE_MS = 250;
const MAY_SUBMIT = new Set(["click", "dblclick", "press"]);

const settle = () =>
  new Promise((resolve) => setTimeout(resolve, SUBMIT_SETTLE_MS));

/**
 * Waits for held requests to be answered after any call, and tells the agent what happened to them. An `act` may
 * carry a `reason`, which is what the question about a held request tells the person
 */
function withSendNotice(tool: AgentTool, plan: PlanRecorder): AgentTool {
  const isAct = tool.name === "act";
  return {
    ...tool,
    ...(isAct && {
      inputSchema: (tool.inputSchema as z.ZodObject<z.ZodRawShape>).extend({
        reason: z
          .string()
          .max(300)
          .optional()
          .describe(
            "Only when this may send data: why, in one sentence. The person reads it when asked to allow the request",
          ),
      }),
    }),
    async run(args) {
      let given = args;
      if (isAct && typeof args === "object" && args !== null) {
        const { reason, ...rest } = args as { reason?: unknown };
        plan.setReason(typeof reason === "string" ? reason : undefined);
        given = rest;
      }
      if (isAct) plan.setLabel(undefined);
      const result = await tool.run(given);
      // "Clicked e5 (button "Send")." names the element; the question shows its name
      if (isAct && result.ok)
        plan.setLabel(/\(\w[\w ]*? "([^"]{1,80})"\)/.exec(result.message)?.[1]);
      if (isAct && MAY_SUBMIT.has((given as { kind?: string })?.kind ?? ""))
        await settle();
      await plan.settled();
      const notes = plan.takeNotes();
      if (notes.length === 0) return result;
      const note = notes.join("; ");
      return result.ok
        ? ({ ...result, message: `${result.message} ${note}` } as ToolResult)
        : { ok: false, error: `${result.error} ${note}` };
    },
  };
}

const ACT_FOR_PLANS =
  "Do one thing to an element of the latest snapshot: click, fill (type text), select (an option of a dropdown), " +
  "check, uncheck, hover, dblclick, clear or press (a key). Nothing is written by act: record it with step once it " +
  "worked. A request that sends data (a form submit) is held and the person is asked first; the answer comes " +
  "back in this call's result. Say why in reason when the call may send. Take a new snapshot after the page changes.";

/** The planner's tools, bound to a run: the shared ones that read and act, and the ones that write the plan */
export function createPlanTools(
  context: ToolContext,
  plan: PlanRecorder,
): AgentTool[] {
  const bound = Object.assign(context, { plan });
  return [
    snapshot(context),
    navigate(context),
    { ...act(context), description: ACT_FOR_PLANS },
    useSecret(context),
    ...(hasVariables(context) ? [useVariable(context)] : []),
    step(bound),
    seen(bound),
    notDone(bound),
    question(bound),
    finish(context),
  ].map((tool) => withSendNotice(tool, plan));
}
