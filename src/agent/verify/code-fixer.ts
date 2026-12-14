import { z } from "zod";
import { maskText } from "../../config/mask.js";
import type { StepRecorder } from "../recording.js";
import {
  defineTool,
  shortMessage,
  type AgentTool,
  type ToolContext,
  type ToolResult,
} from "../tools/context.js";
import type { AgentVerdict, CodeSuggestion } from "../types.js";
import type { WrittenRun } from "./run-written.js";

/** How many times the agent may suggest code */
const TRIES = 2;

/** The tools that only look: what the agent does on the page would not be in the code it suggests */
const LOOKS: ReadonlySet<string> = new Set(["snapshot", "screenshot"]);

export interface CodeFixerInput {
  context: ToolContext;
  /** A recorder that repairs a step of custom code */
  steps: StepRecorder;
  /** Shows the person the code and asks whether it may run */
  approve(suggestion: CodeSuggestion): Promise<boolean>;
  /** Asks whether the test may be run at all; undefined when it needs no yes */
  mayRun?(): Promise<boolean>;
  /** Runs the test as it is in the spec now */
  run(onLine: (line: number) => void): Promise<WrittenRun>;
}

/**
 * Lets the agent repair a step that is code. Code can do anything on the person's computer and the agent reads pages
 * that may mislead it, so what it suggests is neither run nor written before the person said yes to it, every time.
 */
export class CodeFixer {
  public verdict: AgentVerdict | undefined;
  private tries = 0;
  /** Why the last suggestion failed */
  private error: string | undefined;

  constructor(private readonly input: CodeFixerInput) {}

  public wrap(tools: readonly AgentTool[]): AgentTool[] {
    const { context } = this.input;
    return [
      ...tools.filter(({ name }) => LOOKS.has(name)),
      this.suggestTool(context),
      this.removeTool(context),
      this.finishTool(context),
    ];
  }

  /** Nothing to do: code that did not work is taken out at once */
  public restore(): void {}

  private get step(): number {
    return this.input.steps.first + 1;
  }

  private suggestTool(context: ToolContext): AgentTool {
    return defineTool({
      name: "suggestCode",
      description:
        "Suggest the code to write in place of the step. The person reads it and decides whether it runs; then the whole " +
        "test is run with it. When that fails you get the error and may suggest once more.",
      inputSchema: z.object({
        code: z
          .string()
          .min(1)
          .describe(
            "The TypeScript statements, complete, as they stand in the test function. Change a check (expect) only when the page shows it is out of date, not to hide a bug",
          ),
        why: z
          .string()
          .min(1)
          .max(200)
          .describe(
            "One sentence for the person: what changed on the page, and what the code does about it",
          ),
      }),
      execute: ({ code, why }) => this.suggest(code, why),
    })(context);
  }

  private removeTool(context: ToolContext): AgentTool {
    return defineTool({
      name: "removeStep",
      description:
        "Suggest taking the step out of the test, when it is no part of what the test does: a stray or broken statement " +
        "such as a name that is not defined. The person decides, as for suggestCode; then the whole test is run without " +
        "it, or a check that no longer fits the test.",
      inputSchema: z.object({
        why: z
          .string()
          .min(1)
          .max(200)
          .describe(
            "One sentence for the person: why the test does not need the step",
          ),
      }),
      execute: ({ why }) => this.suggest("", why),
    })(context);
  }

  private finishTool(context: ToolContext): AgentTool {
    return defineTool({
      name: "finish",
      description:
        "End the run without a suggestion, when other code would not help: the application does the wrong thing, or a check " +
        "in the code expects the wrong thing and you cannot tell what it should expect. Say in the summary what you looked for and what the page has instead. Markdown: **bold** for what the person must do, `code` for names and values.",
      inputSchema: z.object({
        summary: z.string().min(1),
        wrong: z.enum(["app", "check"]).optional(),
      }),
      execute: async ({ summary, wrong }) => {
        this.verdict = {
          ...this.told("failed"),
          status: wrong === "app" ? "app" : "failed",
        };
        context.finish(summary);
        return { ok: true, message: "Finished." };
      },
    })(context);
  }

  private told(status: AgentVerdict["status"]): AgentVerdict {
    return {
      status,
      repairs: Math.max(0, this.tries - 1),
      step: this.step,
      ...(this.error !== undefined && { error: this.error }),
    };
  }

  private async suggest(code: string, why: string): Promise<ToolResult> {
    const { context, steps } = this.input;
    const problem =
      // What the person would be shown is not what would run
      maskText(code) === code
        ? steps.codeProblem(code, context.secrets.allowed)
        : "the code holds the value of a secret: read it as secrets.NAME";
    if (problem)
      return { ok: false, error: `suggestCode(): ${problem}. Not shown yet` };
    const approved = await this.input.approve({
      step: this.step,
      before: steps.codeBefore,
      after: code.trim(),
      why,
      ...(this.error !== undefined && { error: this.error }),
    });
    const done = (summary: string): ToolResult => {
      context.finish(summary);
      return { ok: true, message: "Finished." };
    };
    if (!approved) {
      this.verdict = this.told("declined");
      return done(why);
    }
    const first = this.tries++ === 0;
    steps.putCode(code);
    if (first && (await this.input.mayRun?.()) === false) {
      this.verdict = this.told("not-run");
      return done(why);
    }
    return this.run(why, done);
  }

  private async run(
    why: string,
    done: (summary: string) => ToolResult,
  ): Promise<ToolResult> {
    const { context, steps } = this.input;
    const told = { type: "verify" as const, run: this.tries, of: TRIES };
    context.emit({ ...told, state: "running" });
    const result = await this.input.run((line) => {
      const step = steps.stepAt(line);
      if (step !== undefined) context.emit({ ...told, state: "running", step });
    });
    if (result.status !== "failed") {
      this.error =
        result.status === "not-run" ? maskText(result.error) : undefined;
      this.verdict = this.told(result.status);
      context.emit({
        ...told,
        state: result.status,
        ...(this.error !== undefined && { error: this.error }),
      });
      return done(why);
    }
    const step = steps.stepAt(result.line);
    this.error = maskText(shortMessage(result.error));
    this.verdict = this.told("failed");
    steps.takeOut();
    context.emit({
      ...told,
      state: "failed",
      error: this.error,
      ...(step !== undefined && { step }),
    });
    if (this.tries >= TRIES) return done(this.error);
    return {
      ok: false,
      error:
        `suggestCode(): the test was run with your code and failed${step === undefined ? "" : ` at step ${step}`}: ${this.error}\n\n` +
        "Suggest other code once more, or call finish with wrong when the application or a check is wrong." +
        (result.page === undefined
          ? ""
          : `\n\nThe page when it failed:\n\n${maskText(result.page)}`),
    };
  }
}
