import { z } from "zod";
import { assertModelObject, type AgentModel } from "./model.js";
import { DATA_RULES } from "./prompt.js";
import { modelRefusal, type ModelRefusal } from "./refusal.js";
import type { AiModule } from "./sdk-tools.js";

/** A failed test and what is known about it. Give what there is: more makes a better answer */
export interface FailedTest {
  /** Full name of the test */
  name: string;
  browser?: string;
  environment?: string;
  error: string;
  /** The test's steps in order, each as its statement in the spec */
  steps?: string[];
  /** The 1-based number of the step it failed at */
  failedStep?: number;
  /** The page as text at the moment it failed (a run's evidence), with secrets masked */
  page?: string;
  /** The errors the page logged */
  console?: string[];
  /** The errors of the attempts before, when the test was run again */
  attempts?: string[];
  /** How the test ended in the runs before, newest first */
  history?: ("passed" | "failed")[];
  /** The other tests of the run: how many there are, and the errors of those that failed too */
  run?: { tests: number; failed: { name: string; error: string }[] };
}

const VERDICTS = ["app", "test", "environment", "unknown"] as const;
const SOURCES = ["step", "console", "page", "history", "run"] as const;

/** Why a test failed, in words for a person */
export interface FailureExplanation {
  /** What is probably wrong: the application, the test, or the environment it ran in. `unknown`: it cannot be told */
  verdict: (typeof VERDICTS)[number];
  /** Two or three sentences */
  text: string;
  /** What it was told from, most telling first */
  evidence: {
    source: (typeof SOURCES)[number];
    /** With `source: "step"`: its 1-based number */
    step?: number;
    text: string;
  }[];
}

export interface ExplainOptions {
  /** The model, as an object from an AI SDK provider package. A string is refused */
  model: AgentModel;
  test: FailedTest;
  signal?: AbortSignal;
}

/** What the call used, for its cost: `cachedInputTokens` (part of `inputTokens`) only when the provider reported it */
interface ExplainUsage {
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}

/** The explanation, or why there is none; `refusal` when a gateway in front of the model said no */
export type ExplainResult = ExplainUsage &
  (
    | { ok: true; explanation: FailureExplanation }
    | { ok: false; error: string; refusal?: ModelRefusal }
  );

const answer = z.object({
  verdict: z.enum(VERDICTS),
  text: z.string().describe("Two or three short sentences for a person"),
  evidence: z
    .array(
      z.object({
        source: z.enum(SOURCES),
        step: z.number().int().nullable(),
        text: z.string().describe("At most ten words"),
      }),
    )
    .describe("At most four, the most telling first; none when unknown"),
});

const SYSTEM = `You tell a person why their browser test failed. Decide which it probably is:
- app: the application does the wrong thing (an error of the server, an error page, a wrong value). The test is right to fail.
- test: the application looks fine and the test is out of date or was never right (an element was renamed or moved, a wait is missing, a value changed on purpose).
- environment: neither had a chance (the site does not answer, a sign-in or data is missing, a certificate, the browser).
- unknown: what you are given does not tell them apart. Say what is missing. Do not guess.

A check that fails on a page that otherwise works is app, unless something shows the change was meant. Many tests that fail the same way point to the environment or the application, not to one test.

## How you write
- Plain words for somebody who does not know the code. Say what happened on the page first, then why. No advice on what to do next.
- Name elements by what is written on them, and quote the page's own words.
- Each piece of evidence is a fact that stands in what you are given, with its source: step (with its number), console, page, history (earlier runs), run (the other tests of this run).

${DATA_RULES}`;

/** The most of the page that goes to the model, in characters */
const MAX_PAGE = 12_000;
const MAX_OTHERS = 10;
const MAX_LINE = 1000;

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const list = (lines: readonly string[]) =>
  lines.map((line) => `- ${cut(line, MAX_LINE)}`).join("\n");

/** What is known about the failure, as the model reads it; a part that is not known is not mentioned */
export function failureText(test: FailedTest): string {
  const { steps, failedStep, page, run } = test;
  const parts: [string, string | undefined][] = [
    [
      "The test",
      [
        test.name,
        test.browser && `Browser: ${test.browser}`,
        test.environment && `Environment: ${test.environment}`,
      ]
        .filter(Boolean)
        .join("\n"),
    ],
    [
      failedStep === undefined
        ? "The error"
        : `The error, at step ${failedStep}`,
      cut(test.error, 4000),
    ],
    [
      "Its steps",
      steps?.map((step, i) => `${i + 1}. ${cut(step, MAX_LINE)}`).join("\n"),
    ],
    ["The page when it failed", page && cut(page, MAX_PAGE)],
    ["Errors the page logged", test.console && list(test.console)],
    ["Errors of the attempts before", test.attempts && list(test.attempts)],
    ["Earlier runs, newest first", test.history?.join(", ")],
    [
      "The rest of this run",
      run &&
        `${run.tests} tests, of which ${run.failed.length} others failed.\n${list(
          run.failed
            .slice(0, MAX_OTHERS)
            .map(({ name, error }) => `${name}: ${error}`),
        )}`,
    ],
  ];
  return parts
    .flatMap(([title, text]) => (text ? [`## ${title}\n${text.trim()}`] : []))
    .join("\n\n");
}

/**
 * Asks a model why a test failed. It reads only what `test` holds: no browser is opened and nothing is run. Needs the
 * optional packages `ai` and `zod`. Never rejects for what the model or its provider does.
 */
export async function explainFailure(
  { model, test, signal }: ExplainOptions,
  deps: { importAi?: () => Promise<AiModule> } = {},
): Promise<ExplainResult> {
  assertModelObject(model);
  const ai = await (deps.importAi ?? (() => import("ai")))();
  try {
    const { output, usage } = await ai.generateText({
      model,
      system: SYSTEM,
      prompt: failureText(test),
      output: ai.Output.object({ schema: answer }),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      ...(signal && { abortSignal: signal }),
    });
    const known = test.steps?.length ?? 0;
    const inputTokens = usage.inputTokens ?? 0;
    const outputTokens = usage.outputTokens ?? 0;
    const cached = usage.inputTokenDetails?.cacheReadTokens;
    return {
      ok: true,
      tokens: usage.totalTokens ?? inputTokens + outputTokens,
      inputTokens,
      outputTokens,
      ...(typeof cached === "number" && { cachedInputTokens: cached }),
      explanation: {
        verdict: output.verdict,
        text: output.text.trim(),
        evidence: output.evidence
          // A step it made up is no evidence
          .filter(
            ({ source, step }) =>
              source !== "step" ||
              (step !== null && step >= 1 && (known === 0 || step <= known)),
          )
          .slice(0, 4)
          .map(({ source, step, text }) => ({
            source,
            ...(source === "step" && step !== null && { step }),
            text: text.trim(),
          })),
      },
    };
  } catch (error) {
    signal?.throwIfAborted();
    const refusal = modelRefusal(error);
    return {
      ok: false,
      tokens: 0,
      inputTokens: 0,
      outputTokens: 0,
      error: error instanceof Error ? error.message : String(error),
      ...(refusal && { refusal }),
    };
  }
}

/** An explanation is short; the rest is room to think in */
const MAX_OUTPUT_TOKENS = 8000;
