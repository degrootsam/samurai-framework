import type { RecorderEvent } from "../recorder/normalise.js";
import type { Step, TestLocation, TestUse } from "../steps/model.js";
import type { BrowserPermission } from "../flows/core/permissions.js";
import type { ProjectOptions } from "../runner/project.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { AgentLimits } from "./limits.js";
import type { AgentModel } from "./model.js";
import type { ModelRefusal } from "./refusal.js";
import type { PlanSendQuestion } from "./plan/send-question.js";

/** What the agent does, as a stream both the app and the command line render */
export type AgentEvent =
  /** The agent's plan: what it intends to do, in a few lines */
  | { type: "plan"; text: string }
  /** A tool was called; secret values are removed from `args` */
  | { type: "tool-call"; tool: string; args: unknown }
  /** A step was written to the spec: the recorder event, the statement it produced and the file's new content */
  | { type: "step"; event: RecorderEvent; code?: string; source: string }
  /**
   * The agent needs the person; answer through the session. With `send` it is a planning run holding a request
   * that would change data: answer `send` to let that one request go, anything else (`decline`) to stop it
   */
  | {
      type: "question";
      id: string;
      question: string;
      options?: string[];
      send?: PlanSendQuestion;
      /** It asks whether the written test may be run (`verify`): answer `run` to let it, anything else not to */
      verify?: true;
      /**
       * The agent suggests code for a step (`fix`): show it all, and answer `run` to run and write it, anything else not
       * to. It can do whatever a program on this computer can
       */
      code?: CodeSuggestion;
      /**
       * The agent wants to take a step of the person's out of the test (`earlierSteps`): show it, and answer `remove` to
       * let it, anything else to keep the step
       */
      remove?: StepEditQuestion;
      /**
       * The agent wants to replace a step of the person's with its own (`earlierSteps`): show both, and answer `change`
       * to let it, anything else to keep the step
       */
      change?: StepEditQuestion;
      /**
       * The agent wants to give the test browser permissions and a location (`setPermissions`): show them, and answer
       * `allow` to let it, anything else not to
       */
      permissions?: PermissionsQuestion;
    }
  /** Tokens used by one model call */
  | {
      type: "usage";
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      /** Input tokens the provider read from its prompt cache, when it reports them */
      cachedInputTokens?: number;
    }
  /** Continue mode: the agent went back, and writes its steps after the first `at` steps of the test from now on */
  | { type: "continue-at"; at: number }
  /** Continue mode: the person said yes, and the agent changed or took out one of their steps (`earlierSteps`) */
  | { type: "step-edit"; edit: StepEdit }
  /**
   * The person said yes, and the agent changed the test's own permissions and location (`setPermissions`): `source` is
   * the spec now
   */
  | { type: "permissions"; change: PermissionsChange; source: string }
  /** Continue mode: step `n` of `total` (1-based) is being replayed on the page; it is not written again */
  | { type: "replay"; n: number; total: number; text: string }
  /**
   * Continue mode with `verify` and `earlierSteps`: step `step` failed while replaying (`error`), and the agent fixes it
   * first. It goes back to that step (a `continue-at` event comes first) and asks before it changes it; once it is
   * fixed, the replay goes on to where the agent continues after the first `continueAt` steps (`replay` and
   * `continue-at` events)
   */
  | { type: "replay-fix"; step: number; error: string; continueAt: number }
  /** A planning run recorded step `n` of the plan file */
  | { type: "plan-step"; n: number; text: string }
  /**
   * Only with `verify`: the test the agent wrote is being run, for the `run`th time of at most `of`, or how that
   * went. After `failed` the agent repairs it, unless it was the last run
   */
  | {
      type: "verify";
      state: "running" | "passed" | "failed" | "not-run";
      run: number;
      of: number;
      /** With `failed`: the error. With `not-run`: why it could not run */
      error?: string;
      /** The 1-based number of the step it is at (`running`) or failed at, when known */
      step?: number;
    }
  | { type: "ended"; result: AgentResult }
  /**
   * Only with `liveView`: the page as the browser shows it now. Frames are not part of the recorded event log:
   * `onEvent` gets each one, `session.events` only the newest one a slow reader has not seen yet
   */
  | LiveFrameEvent
  /** Only with `liveView`: the page's address or title changed (sent once at the start too) */
  | { type: "url"; url: string; title: string; at: number }
  /** Only with `liveView`: the agent did something to an element; sent right after the action, before the frame that shows its result */
  | LiveActedEvent
  /**
   * Only in a run that follows a plan (`plan`), and only when the plan's steps can be read: the agent says which
   * plan step it starts, by calling the `planStep` tool. Not sent twice in a row for the same step, and never for
   * a number outside the plan
   */
  | PlanStepEvent
  /** Only with `liveView`: the agent's own one-line commentary, from the `note` it gave to a tool call */
  | NarrationEvent
  /**
   * Only while the person drives (`takeOver()`): the page opened a file chooser. Answer with `chooseFiles`; an empty
   * list leaves the page's field as it was
   */
  | { type: "file-chooser"; multiple: boolean; at: number }
  /**
   * Only while the person drives: the browser asks for something a streamed page cannot show, such as the sign-in
   * prompt of an HTTP server (`sign-in`)
   */
  | { type: "outside"; kind: "sign-in"; at: number }
  /**
   * Only with `rememberSecretSites`: the person answered "always allow on this site" when the agent asked to type the
   * secret `name` on `site` (an origin), which is not one of its own. Save it for the caller's next runs (with the
   * secret's `secretSites`); for the rest of this run the site counts as the secret's own (a plain field still asks)
   */
  | { type: "secretSite"; name: string; site: string };

/** The agent is on this step of the plan it follows */
export interface PlanStepEvent {
  type: "planStep";
  /** 0-based index into the plan's steps (the plan's step number minus one) */
  index: number;
  /** The number of steps in the plan */
  total: number;
  at: number;
}

/** A short sentence the agent wrote about what it saw or will do next; secret values and typed values are removed */
export interface NarrationEvent {
  type: "narration";
  /** One line, at most 160 characters */
  text: string;
  at: number;
}

/** One picture of the page. `width`/`height` and the box of `acted` events are CSS pixels of the viewport; the image is `width` x `devicePixelRatio` pixels wide */
export interface LiveFrameEvent {
  type: "frame";
  mime: "image/jpeg" | "image/png";
  /** The image, Base64 */
  data: string;
  /** The viewport in CSS pixels */
  width: number;
  height: number;
  devicePixelRatio: number;
  /** Epoch milliseconds when the frame was taken */
  at: number;
}

/** The element the agent acted on and what it did */
export interface LiveActedEvent {
  type: "acted";
  /** The element's box in CSS pixels from the viewport's top left, the coordinate space of the frames */
  box: { x: number; y: number; width: number; height: number };
  /** For example `clicked "Pay now"`; never holds a typed value */
  label: string;
  /** The number of steps in the test after this action wrote its step (absent when it wrote none) */
  step?: number;
  at: number;
}

/** What `liveView` can set */
export interface LiveViewOptions {
  /** The most frames per second while the page changes or an action runs. 0.2 to 10. @default 4 */
  maxFps?: number;
  /** JPEG quality, 1 to 100 (PNG is the fallback for a browser that cannot do JPEG). @default 60 */
  quality?: number;
}

/** Code the agent suggests in place of a step; nothing is run or written before the person said yes */
export interface CodeSuggestion {
  /** The 1-based number of the step */
  step: number;
  /** The step's code as it is in the test, and the code suggested */
  before: string;
  after: string;
  /** The agent's sentence about it */
  why: string;
  /** Why the suggestion before this one failed */
  error?: string;
}

/** A step of the person's the agent changed or took out (`earlierSteps`) */
export interface StepEdit {
  kind: "changed" | "removed";
  /** The 0-based index in the test now: of the changed step, or where the removed one would go back */
  index: number;
  /** The person's step as it was */
  before: Step;
  /** The agent's step in its place (`changed`) */
  after?: Step;
  /** The agent's sentence about it */
  why: string;
}

/** A step of the person's the agent asks to change (`after` is set) or to take out of the test (`earlierSteps`) */
export interface StepEditQuestion {
  /** The 1-based number of the step */
  step: number;
  /** The step as it is in the test */
  before: string;
  /** The agent's step that would replace it */
  after?: string;
  /** The agent's sentence about it */
  why: string;
}

/** What the agent asks before it gives the test browser permissions and a location */
export interface PermissionsQuestion {
  /** The permissions the agent asks for */
  permissions: BrowserPermission[];
  /** The fixed place it asks for, when it asks for one */
  location?: TestLocation;
  /** The agent's sentence about it */
  reason: string;
}

/**
 * The agent changed the test's own `use.permissions` and `use.geolocation`. To undo it, write `before` back with the
 * step codec: `applyEdit(source, { op: "use", test, permissions: before.permissions ?? [], geolocation: before.geolocation ?? null })`
 */
export interface PermissionsChange {
  /** The test's own permissions and location before the agent's first change in the run (`{}`: it had none) */
  before: TestUse;
  /** And now */
  after: TestUse;
  /** The agent's sentence about the last change */
  reason: string;
}

/** What running the written test showed */
export interface AgentVerdict {
  /**
   * `passed`, or `failed` in spite of the repairs (or the run ended before them). `app`: it failed and the agent thinks
   * the application is wrong. `not-run`: the test could not be run (`error` says why), or the person said no.
   * `declined`: the person did not let the code the agent suggested run
   */
  status: "passed" | "failed" | "app" | "not-run" | "declined";
  /** How often the agent repaired the test and it was run again */
  repairs: number;
  /** The error of the last run that failed, or why it could not run */
  error?: string;
  /** The 1-based number of the step it failed at, when known */
  step?: number;
}

export type AgentEndReason =
  | "finished"
  | "stopped"
  | "step-limit"
  | "token-limit"
  | "time-limit"
  | "error";

/** How a run ended and what it left behind: the spec is valid whatever the reason */
export interface AgentResult {
  reason: AgentEndReason;
  /** The agent's own summary when it finished */
  summary?: string;
  /** The error text when `reason` is `error` */
  error?: string;
  /**
   * With `error`: the model's endpoint (a gateway in front of the model) refused the request with a `{ error, code }` answer:
   * its HTTP status, `code` and `retry-after` in seconds. Absent for any other failure
   */
  refusal?: ModelRefusal;
  /**
   * Set (to `"replay"`) when `reason` is `error` and the run failed while replaying the steps of an existing test
   * (`continueAt`), before the agent wrote anything: the test file was not changed. Absent for every other result,
   * including a failure after the replay.
   */
  failedIn?: "replay";
  /** With `failedIn`: the 1-based number of the step that failed or cannot be replayed (as in "step N ..."), when known */
  replayStep?: number;
  /**
   * With `failedIn`, when the agent may fix a step that fails while replaying (`verify` and `earlierSteps`): `kept`,
   * the person kept the step it asked to change; `failed`, it could not fix it, or may not (custom code, a fixture
   * that fails). The test is as it was before the run either way
   */
  replayFix?: "kept" | "failed";
  file: string;
  /** Full name of the test the steps went into */
  test: string;
  steps: number;
  /** With `verify`: what running the test showed; absent when the run ended before it was run */
  verdict?: AgentVerdict;
  /** The person's steps the agent changed or took out, which stay so (`earlierSteps`): absent when there are none */
  edits?: StepEdit[];
  /** The test's own permissions and location the agent changed (`setPermissions`); absent when it changed none */
  permissions?: PermissionsChange;
  /** Names the written steps read with `secrets.<NAME>` */
  secrets: string[];
  tokens: number;
}

/** What every kind of run takes: the model, the goal, the browser and the limits */
export interface BaseAgentOptions extends ProjectOptions {
  /** The model, as an object from an AI SDK provider package. A string is refused */
  model: AgentModel;
  /** What the test should do, in the person's words */
  goal: string;
  /** Where the browser starts. @default the environment's base URL */
  url?: string;
  browser?: SupportedBrowser;
  /** The browser's debugging port. @default DEFAULT_PORT (9223) */
  port?: number;
  /** Run the browser without a window. A person watching or taking over needs one. @default false */
  headless?: boolean;
  /** Origins the agent may navigate to without asking. @default the origin of the start page */
  allowedOrigins?: string[];
  /** Secrets the agent may use, by name; their values are read locally and never sent to the model. @default none */
  secrets?: string[];
  /**
   * The sites (origins) each secret is typed on without asking. A secret not listed has the environment's base
   * URL, else the start page's site. Anywhere else the person is asked. @default {}
   */
  secretSites?: Record<string, string[]>;
  /**
   * Offer "always allow on this site" when the agent asks to type a secret on a site that is not its own. That answer
   * remembers only the site, not the field: a plain field there is still asked about. The run then emits a
   * `secretSite` event for the caller to save, for example into its `secretSites`.
   * @default false
   */
  rememberSecretSites?: boolean;
  /** CSS selectors of fields whose value must never be shown to the model, besides password fields */
  secretFields?: string[];
  /** Whether the model takes images, so `screenshot` works. @default false */
  vision?: boolean;
  limits?: Partial<AgentLimits>;
  /**
   * Stream what the agent's page looks like: `frame`, `url` and `acted` events. Frames come only while the page
   * changes, an action runs or the person drives, and a slow consumer misses frames instead of slowing the
   * agent; while the person drives, the page is looked at up to 10 times a second. `true` takes the defaults. It also
   * turns on `narration` events: the tools then take an optional `note`.
   * @default false
   */
  liveView?: boolean | LiveViewOptions;
  signal?: AbortSignal;
  onEvent?: (event: AgentEvent) => void;
}

export interface AgentOptions extends BaseAgentOptions {
  /** The spec file, absolute or relative to the project folder */
  file: string;
  /** Add a test with this title to the file (creating it) instead of writing into an existing one */
  create?: string;
  /** The existing test to write into (title or index), as for `recordSpec` */
  test?: string | number;
  /**
   * Continue an existing test (needs `test`, not `create`): the number of its steps, from the start, to replay
   * and keep before the agent's own. The browser is opened, steps `0..continueAt-1` are replayed on the page
   * without the model (a `replay` event for each), then the agent writes new steps at that index; the steps
   * after it stay after the new ones. Assertions and evidence (`expect`, `saveOutput`, `screenshot`) are skipped
   * on replay; the test's fixtures are set up first. With a `custom` step among them the test itself is run up to there
   * instead, with its hooks, its `use` options and its checks.
   * Between 0 (nothing replayed, new steps go first) and the number of steps of the test.
   */
  continueAt?: number;
  /**
   * Run the test once the agent has written it, in a browser of its own, and let the agent repair it when it fails (at
   * most `repairs` times, 2 by default): `verify` events and the result's `verdict` tell how that went. The test runs
   * in a child process, through the project's `samurai` command. @default false
   */
  verify?:
    | boolean
    | {
        repairs?: number;
        /** Ask before the test is run: a `question` event with `verify`. @default false */
        ask?: boolean;
      };
  /**
   * Repair the step at `continueAt` (which it needs) instead of adding steps there: the step is taken out, the agent
   * writes what does its work now, and the test is run as with `verify`, repaired once more at most. Unless the test
   * then passes (or could not be run), the file is put back as it was. `error` is what the step failed with. A check
   * (`expect`) is repaired too, when the page shows it is out of date; a saved output and a screenshot are never repaired. For a step of custom code the agent suggests code,
   * which a `question` event with `code` asks about, at most twice. @default false
   */
  fix?: boolean | { error?: string };
  /**
   * With `continueAt` and `verify`: the agent may also go back before an earlier step and write its steps there
   * (`goBack`), replace a step of the test after its own with its own (`replaceStep`), and take one out (`removeStep`).
   * It asks the person before each change (a `question` event with `change` or `remove`); checks may be too; outputs, screenshots
   * and code are never changed or taken out, and a step changed or taken out is put back unless the test passed or
   * could not run (`AgentResult.edits` lists the ones that stay). @default false
   */
  earlierSteps?: boolean;
  /**
   * What a request that changes data (a form submit, a save, a payment) does while the agent writes: `"send"` lets it
   * go, `"ask"` holds it and asks the person through the session first (a `question` event with `send`, as in
   * `runPlan`), once per request. Use `"ask"` on an environment where data must not change unseen. It covers the
   * agent's browser, not the run of the written test (`verify`). @default "send"
   */
  forms?: "send" | "ask";
  /** The text of a plan written earlier (see `runPlan`): a draft to follow and check on the live page */
  plan?: string;
  /**
   * The plan file the `plan` text came from, relative to the project folder (an absolute path is made relative).
   * The test is marked with `{ type: "plan", description: <this path> }` in its `annotations` option
   */
  planFile?: string;
}

/** A planning run: explores the page and writes a Markdown plan, never a spec; it asks before it sends a form */
export interface PlanOptions extends BaseAgentOptions {
  /** The plan file, absolute or relative to the project folder */
  out: string;
  /** The plan's title (`# Plan: {title}`), which is also what the run reports as the name of the test. @default the goal's first 80 characters */
  title?: string;
  /** Overwrite `out` when it exists. @default false */
  force?: boolean;
  /**
   * What a request that changes data (a form submit) does: `"ask"` holds it and asks the person through the
   * session (a `question` event with `send`), `"block"` stops it without asking. @default "ask"
   */
  forms?: "ask" | "block";
}

/** How a planning run ended: `file` is the plan, `steps` the plan steps */
export type PlanResult = Omit<AgentResult, "test" | "verdict">;

/** A planning run in progress; the same controls as an `AgentSession` */
export type PlanSession = Omit<AgentSession, "result"> & {
  readonly result: Promise<PlanResult>;
};

/** A mouse button of `PersonInput` */
export type PersonButton = "left" | "middle" | "right";

/**
 * Input from the person while they drive (after `takeOver()`), at CSS pixels of the streamed frames (the viewport's
 * top left is 0, 0). A modifier held for a click is a `key` down before it and up after it, as a keyboard sends them
 */
export type PersonInput =
  | {
      type: "pointer";
      action: "move" | "down" | "up";
      x: number;
      y: number;
      /** For `down` and `up`. @default "left" */
      button?: PersonButton;
    }
  | { type: "wheel"; x: number; y: number; deltaX: number; deltaY: number }
  /** A key as `KeyboardEvent.key` names it (`a`, `A`, `Enter`, `Shift`, `ArrowDown`); keys it does not know are ignored */
  | { type: "key"; action: "down" | "up"; key: string }
  /** Text put in at the caret in one go: a paste, or what an input method composed */
  | { type: "text"; text: string };

/** A run in progress */
export interface AgentSession {
  readonly events: AsyncIterable<AgentEvent>;
  /** Settles when the run has ended; it never rejects, a failure is `reason: "error"` */
  readonly result: Promise<AgentResult>;
  /** Answers the question with this `id` */
  answer(id: string, text: string): void;
  /** The agent stops acting after the call it is in the middle of */
  pause(): void;
  resume(): void;
  /** The agent stops acting and the person drives the browser */
  takeOver(): void;
  /** The agent carries on from the page as the person left it */
  handBack(): void;
  /**
   * Performs the person's input on the page they see: only while they drive, ignored otherwise. Inputs run one
   * after the other in the order they were given; the promise settles when this one ran (it never rejects)
   */
  input(input: PersonInput): Promise<void>;
  /** Answers the open `file-chooser` with these files (absolute paths); an empty list leaves the field as it was */
  chooseFiles(files: string[]): Promise<void>;
  stop(): void;
}
