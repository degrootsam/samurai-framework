import { z } from "zod";
import type { AgentTool, ToolResult } from "./tools/context.js";
import type { PlanSendOutcome } from "./plan/send-question.js";

/** The path of a URL, for a note */
export function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/**
 * What a run that holds the page's requests for the person keeps between the guard and the tools: why the agent acts
 * and on what (for the question), the requests still waiting for an answer, and what happened to them since the last
 * tool answer. `sendOutcome` words the note; a planning run also writes the plan.
 */
export class SendHold {
  protected notes: string[] = [];
  private reason: string | undefined;
  private label: string | undefined;
  private readonly pending = new Set<Promise<void>>();

  /** A held request ended: a note for the agent's next tool answer */
  public sendOutcome(outcome: PlanSendOutcome): void {
    const what = `${outcome.method} ${pathOf(outcome.url)}`;
    if (outcome.outcome === "sent") {
      const got = [
        outcome.status !== undefined && String(outcome.status),
        outcome.snippet && `"${outcome.snippet}"`,
      ].filter(Boolean);
      this.notes.push(
        `sent: the person allowed ${what}${got.length > 0 ? `, the app answered ${got.join(" ")}` : ""}`,
      );
      return;
    }
    const why =
      outcome.outcome === "declined"
        ? "the person did not allow it"
        : "nobody could be asked";
    this.notes.push(
      `not sent: ${why} (${what}); do not try it again, write no check of what it would show, and say in finish what could not be checked`,
    );
  }

  /** Remembers why the agent is about to act, for the question a held request asks */
  public setReason(text: string | undefined): void {
    this.reason = text;
  }

  /** Remembers the name of the element the agent acted on, for the same question */
  public setLabel(text: string | undefined): void {
    this.label = text;
  }

  public get currentLabel(): string | undefined {
    return this.label;
  }

  public get currentReason(): string | undefined {
    return this.reason;
  }

  /** Remembers a held request's handling; `settled` waits for it */
  public track(done: Promise<void>): void {
    this.pending.add(done);
    void done.finally(() => this.pending.delete(done));
  }

  /** Resolves when no held request is waiting for an answer any more */
  public async settled(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  /** What happened to held requests since the last call, once */
  public takeNotes(): string[] {
    const list = this.notes;
    this.notes = [];
    return list;
  }
}

/** A click or a key can submit a form; the request reaches the guard a moment after the action returns (Chrome) */
const SUBMIT_SETTLE_MS = 250;
const MAY_SUBMIT = new Set(["click", "dblclick", "press"]);

const settle = () =>
  new Promise((resolve) => setTimeout(resolve, SUBMIT_SETTLE_MS));

/**
 * Waits for held requests to be answered after any call, and tells the agent what happened to them. An `act` may
 * carry a `reason`, which is what the question about a held request tells the person
 */
export function withSendNotice(tool: AgentTool, hold: SendHold): AgentTool {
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
        hold.setReason(typeof reason === "string" ? reason : undefined);
        given = rest;
      }
      if (isAct) hold.setLabel(undefined);
      const result = await tool.run(given);
      // "Clicked e5 (button "Send")." names the element; the question shows its name
      if (isAct && result.ok)
        hold.setLabel(/\(\w[\w ]*? "([^"]{1,80})"\)/.exec(result.message)?.[1]);
      if (isAct && MAY_SUBMIT.has((given as { kind?: string })?.kind ?? ""))
        await settle();
      await hold.settled();
      const notes = hold.takeNotes();
      if (notes.length === 0) return result;
      const note = notes.join("; ");
      return result.ok
        ? ({ ...result, message: `${result.message} ${note}` } as ToolResult)
        : { ok: false, error: `${result.error} ${note}` };
    },
  };
}
