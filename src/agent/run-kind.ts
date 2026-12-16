import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import type { ExistingTest } from "../recorder/session-browser.js";
import type { PreparedRun } from "../runner/prepare-run.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { RunSamurai } from "../runner/samurai-process.js";
import type { PlanSendQuestion } from "./plan/send-question.js";
import type { PromptInput } from "./prompt.js";
import type { ReplayError } from "./replay.js";
import type { PersonRecording } from "./take-over.js";
import type { Snapshotter } from "./snapshot.js";
import type { AgentTool, ToolContext, ToolSink } from "./tools/context.js";
import type { PermissionsRun } from "./tools/set-permissions.js";
import type {
  AgentEvent,
  AgentVerdict,
  BaseAgentOptions,
  CodeSuggestion,
  PermissionsChange,
  StepEdit,
  StepEditQuestion,
} from "./types.js";

/** What a run keeps of its work: the spec's steps, or the plan's. `AgentResult` is made from it */
export interface RunSink extends ToolSink {
  /** Steps written so far */
  readonly count: number;
  /** Steps in the file now, when that is more than the run wrote up to: the ones that stay after it too */
  readonly total?: number;
  /** The file the run writes */
  readonly file: string;
  /** Name of the test, or title of the plan */
  readonly testName: string;
  /** The person's steps the run changed or took out (`earlierSteps`) */
  readonly changes?: readonly StepEdit[];
  /** The test's own permissions and location the run changed */
  readonly permissions?: PermissionsChange | undefined;
}

/** Runs the written work before a run may end */
export interface RunVerifier {
  /** How it went so far; undefined until it was run */
  readonly verdict: AgentVerdict | undefined;
  /** The tools with a `finish` of its own */
  wrap(tools: readonly AgentTool[]): AgentTool[];
  /** The run ended in the middle of a repair */
  restore(): void;
}

/** What the sink is made from */
interface SinkInput {
  baseURL: string | undefined;
  emit(event: AgentEvent): void;
}

/** What replaying the test's steps needs from the run */
interface ReplayInput {
  page: Page;
  /** The browser the page is in */
  browserName: SupportedBrowser;
  /** The environment's variables (`env.NAME`) */
  variables: Readonly<Record<string, string | number | boolean>>;
  /** The value of a secret in the run's environment; read locally, never shown */
  secret(name: string): string | undefined;
  /** The values of the custom fixtures set up for the test, by name: steps read their outputs (`order.id`) */
  fixtures?: Readonly<Record<string, unknown>>;
  emit(event: AgentEvent): void;
}

/** What running the written test needs from the run, besides what replaying steps needs */
interface VerifyInput extends Omit<ReplayInput, "emit"> {
  run: RunSamurai;
  /** See `PageSetup.again` */
  again: (() => Promise<void>) | undefined;
  /** Asks the person whether the written test may be run */
  mayRun(question: string): Promise<boolean>;
  /** Shows the person code the agent suggests and asks whether it may run */
  approve(suggestion: CodeSuggestion): Promise<boolean>;
  /** Shows the person a step of theirs the agent wants to take out and asks whether it may */
  approveEdit(question: StepEditQuestion): Promise<boolean>;
  environment: string | undefined;
  signal: AbortSignal;
}

/** What setting up the test on the page gives */
export interface PageSetup {
  teardown(): Promise<Error | undefined>;
  /** The custom fixtures set up, in order; absent when the test itself brought the page here */
  names?: string[];
  /** Their non-secret declared outputs, by fixture name */
  outputs?: Record<string, Record<string, string | number | boolean>>;
  /** Their values, by name */
  values?: Record<string, unknown>;
  /** Set when the test itself brought the page to where the run continues: brings it to where the sink is now, again */
  again?: () => Promise<void>;
}

/** What setting up the test's fixtures needs from the run */
interface FixturesInput {
  page: Page;
  browser: Browser;
  browserName: SupportedBrowser;
  run: PreparedRun;
  /** Whether the project's config lists fixtures */
  projectHasFixtures: boolean;
  signal: AbortSignal;
  emit(event: AgentEvent): void;
}

/**
 * What a run swaps for another kind of run: what it records, which tools it has, what the prompt says and what
 * guards the page. The browser, the limits, the origin policy, the controller and the event stream stay the same.
 */
export interface RunKind<
  O extends BaseAgentOptions = BaseAgentOptions,
  S extends RunSink = RunSink,
> {
  /** The file the result names when no sink was made (the run failed before) */
  file(options: O): string;
  /** Makes the sink; throws a sentence when the file cannot be used. Runs before the browser opens */
  sink(options: O, input: SinkInput): S;
  /** The test the file already has that the run writes into: its `test.use()` options apply to the browser */
  test?(sink: S, options: O): ExistingTest | undefined;
  /**
   * Runs once the browser is open, before the page goes to its start and before `replay`: sets up the fixtures the
   * run's test relies on. Throws when one cannot be set up. `teardown` runs when the run ends and returns the first
   * error of a cleanup that failed
   */
  fixtures?(sink: S, input: FixturesInput): Promise<PageSetup | undefined>;
  /** Whether `fixtures` brings the page to where the run continues: the page then does not go to its start first */
  placesPage?(sink: S): boolean;
  /**
   * Runs after the page is open and before the first snapshot: brings the page to the state the run continues
   * from. Returns the absolute URLs it opened, whose origins the agent may then use too
   */
  replay?(sink: S, input: ReplayInput): Promise<string[]>;
  /** The page is open on `url`: a first step may be recorded */
  opened?(sink: S, url: string): void;
  /** `run` is what a tool that changes the test's permissions needs (`setPermissions`) */
  tools(
    context: ToolContext,
    sink: S,
    options: O,
    run: PermissionsRun,
  ): AgentTool[];
  /** Puts running the written work in front of `finish`; undefined when the run does not */
  verifier?(
    context: ToolContext,
    sink: S,
    options: O,
    input: VerifyInput,
  ): RunVerifier | undefined;
  prompt(input: PromptInput, options: O, sink: S): string;
  /** The first message after the goal: the page as it is now, or that there is none */
  opening(options: O, first: string, sink: S): string;
  /** The run is over, however it ended: what the record still has to become */
  /** The run finished with a step that failed while replaying still not fixed: the error it ends with */
  replayLeft?(sink: S): ReplayError | undefined;
  ended?(sink: S, verdict: AgentVerdict | undefined): void;
  /** Names the secrets the written steps read */
  secrets(sink: S): string[];
  /** Runs once the page is open, before the model's first call */
  guard?(
    page: Page,
    sink: S,
    run: {
      options: O;
      /** Asks the person; `send` makes it a question about one held request */
      ask(
        question: string,
        options: string[],
        send: PlanSendQuestion,
      ): Promise<string>;
      emit(event: AgentEvent): void;
    },
  ): Promise<void>;
  /** What the person's use of the browser does to the record */
  person(input: {
    page: Page;
    sink: S;
    snapshots: Snapshotter;
    baseURL?: string;
  }): PersonRecording;
}
