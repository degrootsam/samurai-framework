import path from "node:path";
import { projectDir } from "../config/config.js";
import {
  Normaliser,
  type Observation,
  type RecorderEvent,
} from "../recorder/normalise.js";
import { prepareSpec, readSpec, SpecWriter } from "../recorder/spec-source.js";
import { linkPlan } from "./plan-link.js";
import {
  declaredIn,
  pruneDeclared,
  type Declared,
} from "./recording-declared.js";
import { stepToSource } from "../steps/emit.js";
import { applyEdit } from "../steps/edit.js";
import { indentOf } from "../steps/text.js";
import { codeProblem, replaceWithCode } from "./verify/code-edit.js";
import { parseSpec } from "../steps/parse.js";
import type { Step, TestInput } from "../steps/model.js";

export interface StepRecorderOptions {
  /** The spec file, absolute or relative to the project folder */
  file: string;
  /** Add a test with this title (and create the file) */
  create?: string | undefined;
  /** The existing test to write into, as for `recordSpec` */
  test?: string | number | undefined;
  /** The plan the test is made from, as `AgentOptions.planFile`: written on the test as a `plan` annotation */
  planFile?: string | undefined;
  /** Continue the test: the steps are written at this index, and the ones from it on stay after them */
  at?: number | undefined;
  /** Repair the step at `at`: see `takeOut` */
  fix?: boolean | undefined;
  /** Relative URLs are written against this */
  baseURL?: string | undefined;
  /** Called after each event is written, with the statement it produced and the file's new content */
  onStep?: (
    event: RecorderEvent,
    code: string | undefined,
    source: string,
  ) => void;
}

/** What `StepRecorder.restore` brings back */
export interface Checkpoint {
  source: string;
  removed: { step: Step; at: number }[];
  later: Step[];
}

/** The steps that say what the application should do, or are not steps the agent can write */
const NOT_FIXABLE: readonly Step["kind"][] = [
  "expect",
  "expectPage",
  "saveOutput",
  "screenshot",
];

function fixable(step: Step | undefined, at: number): Step {
  if (!step) throw new Error(`fix: the test has no step ${at + 1}`);
  if (NOT_FIXABLE.includes(step.kind))
    throw new Error(
      `fix: step ${at + 1} (${stepToSource(step)}) is not one the agent may change`,
    );
  return step;
}

/** The statement an event wrote, `undefined` for a removal */
function codeOf(event: RecorderEvent): string | undefined {
  return event.op === "remove" ? undefined : stepToSource(event.step);
}

/** What a tool tells the model about the steps it wrote */
export function writtenText(events: readonly RecorderEvent[]): string {
  const codes = events.flatMap((event) => codeOf(event) ?? []);
  return codes.length > 0 ? ` Step written: ${codes.join(" ")}` : "";
}

/**
 * Writes the agent's steps the way a recording does: an observation goes through the recorder's normaliser and
 * `SpecWriter`, so the file is a valid spec after every call and holds only typed steps.
 */
export class StepRecorder {
  private normaliser: Normaliser;
  private readonly writer: SpecWriter;
  private steps: number;
  /** Steps the test has before the agent's: `undo` never goes below them. `goBack` lowers it */
  private start: number;
  /** The person's steps the agent took out (`removeLater`), the last last, each with its place among `after` */
  private removed: { step: Step; at: number }[] = [];
  /** What the test declared before the agent wrote anything: `undo` leaves these */
  private readonly declared: Declared;
  public readonly testIndex: number;
  /** The test the steps go into, by its full name */
  public readonly testName: string;
  public readonly file: string;
  /** The test's steps before the index the agent writes at, in order: what continue mode replays */
  private earlier: readonly Step[];
  /** The test's steps from that index on, which stay after the agent's */
  private later: Step[];
  /** The agent continues an existing test: `before` was replayed, `after` stays behind its steps */
  public readonly continuing: boolean;
  /** The step at that index, when the agent is to repair it */
  public readonly fixing: Step | undefined;
  /** The spec before the agent changed anything */
  private readonly original: string;
  /** The inputs the test declares, with their defaults */
  public readonly inputs: readonly TestInput[];
  /** The fixtures its function destructures, as written */
  public readonly fixtureNames: readonly string[];

  constructor(private readonly options: StepRecorderOptions) {
    this.file = path.resolve(projectDir(), options.file);
    const spec = prepareSpec(this.file, readSpec(this.file, options), {
      ...options,
      atName: "continueAt",
    });
    const test = parseSpec(spec.source)[spec.testIndex]!;
    const written = test.steps.map(({ step }) => step);
    this.earlier = written.slice(0, spec.at);
    this.fixing = options.fix ? fixable(written[spec.at], spec.at) : undefined;
    this.original = spec.source;
    this.later = written.slice(spec.at + (this.fixing ? 1 : 0));
    this.inputs = test.inputs ?? [];
    this.fixtureNames = test.fixtures?.names ?? [];
    this.continuing = options.at !== undefined;
    this.testName = spec.testName;
    this.writer = new SpecWriter(spec.source, this.file, spec.testIndex);
    this.testIndex = spec.testIndex;
    this.declared = declaredIn(spec.source, spec.testIndex);
    const planFile = options.planFile;
    if (planFile !== undefined)
      this.writer.rewrite((source) =>
        linkPlan(source, spec.testIndex, planFile),
      );
    this.steps = spec.at;
    this.start = spec.at;
    this.normaliser = this.fresh();
  }

  /** Steps the test had before the agent's own: `undo` never goes below them */
  public get first(): number {
    return this.start;
  }

  public get before(): readonly Step[] {
    return this.earlier;
  }

  public get after(): readonly Step[] {
    return this.later;
  }

  /**
   * Continue mode: the agent writes its steps before step `n` (1-based) of the person's from now on, and the person's
   * steps from `n` on stay after them. Only while it has written none; returns why not, or undefined
   */
  public goBack(n: number): string | undefined {
    if (!this.continuing || this.fixing) return "only when continuing a test";
    if (this.steps > this.start)
      return `undo your ${this.steps - this.start} steps first`;
    if (!Number.isInteger(n) || n < 1 || n > this.start)
      return `step ${n} is not one before yours; those are 1 to ${this.start}`;
    const code = this.earlier.findIndex(({ kind }) => kind === "custom");
    if (code >= 0)
      return `step ${code + 1} is custom code, which cannot be replayed`;
    this.later = [...this.earlier.slice(n - 1), ...this.later];
    this.earlier = this.earlier.slice(0, n - 1);
    this.start = this.steps = n - 1;
    this.normaliser = this.fresh();
    return undefined;
  }

  /** The person's step `n` (1-based), one after the agent's, when the agent may take it out; else why not */
  public removable(n: number): { step: Step } | { problem: string } {
    const step = this.later[n - 1 - this.steps];
    if (!this.continuing || this.fixing || !step)
      return {
        problem: `step ${n} is not one of yours after the agent's; those are ${this.steps + 1} to ${this.steps + this.later.length}`,
      };
    if (NOT_FIXABLE.includes(step.kind) || step.kind === "custom")
      return {
        problem: `step ${n} (${stepToSource(step)}) is not one the agent may take out: checks, outputs, screenshots and code stay`,
      };
    return { step };
  }

  /** Takes the person's step `n` (1-based), one after the agent's, out of the test; returns why not, or undefined */
  public removeLater(n: number): string | undefined {
    const found = this.removable(n);
    if ("problem" in found) return found.problem;
    const { step } = found;
    const at = n - 1 - this.steps;
    const source = this.writer.write({ op: "remove", index: n - 1 });
    this.later.splice(at, 1);
    this.removed.push({ step, at });
    this.options.onStep?.({ op: "remove", index: n - 1 }, undefined, source);
    return undefined;
  }

  /** The person's steps the agent took out, in order */
  public get removedSteps(): readonly Step[] {
    return this.removed.map(({ step }) => step);
  }

  /** The person's steps the agent took out go back where they were; the agent's own stay */
  public putBackRemoved(): void {
    for (const { step, at } of this.removed.reverse()) {
      const source = this.writer.write({
        op: "insert",
        index: this.steps + at,
        step,
      });
      this.later.splice(at, 0, step);
      this.options.onStep?.(
        { op: "insert", index: this.steps + at, step },
        stepToSource(step),
        source,
      );
    }
    this.removed = [];
  }

  /** The spec as it is now, with what `restore` needs to bring it back */
  public checkpoint(): Checkpoint {
    return {
      source: this.source,
      removed: [...this.removed],
      later: [...this.later],
    };
  }

  private fresh(): Normaliser {
    return new Normaliser({
      at: this.steps,
      ...(this.options.baseURL !== undefined && {
        baseURL: this.options.baseURL,
      }),
    });
  }

  /** Steps in the test now */
  public get total(): number {
    return this.parsed().length;
  }

  /** Steps in the test up to where the agent writes the next one */
  public get count(): number {
    return this.steps;
  }

  /** The spec as it is now */
  public get source(): string {
    return this.writer.rewrite((source) => source);
  }

  private parsed() {
    return parseSpec(this.source)[this.testIndex]!.steps;
  }

  /** All the test's steps now, the ones after the agent's included */
  public all(): Step[] {
    return this.parsed().map(({ step }) => step);
  }

  /** The steps up to where the agent writes the next one */
  public upToOwn(): Step[] {
    return this.all().slice(0, this.steps);
  }

  /** The steps the agent wrote */
  public written(): Step[] {
    return this.upToOwn().slice(this.first);
  }

  /** The 1-based number of the step on `line` (1-based) of the spec, undefined when there is none */
  public stepAt(line: number | undefined): number | undefined {
    if (line === undefined) return undefined;
    const { source } = this;
    const lineOf = (offset: number) =>
      source.slice(0, offset).split("\n").length;
    const found = this.parsed().findIndex(
      ({ start, end }) => lineOf(start) <= line && line <= lineOf(end),
    );
    return found < 0 ? undefined : found + 1;
  }

  /** Puts the spec back to a version of it from this run */
  public restore({ source, removed, later }: Checkpoint): void {
    const own = this.parsed().length - this.later.length;
    this.removed = [...removed];
    this.later = [...later];
    this.writer.rewrite(() => source);
    this.steps += this.parsed().length - this.later.length - own;
    this.normaliser = this.fresh();
  }

  /** Takes the step to repair out of the test, for the agent to write again */
  public takeOut(): void {
    if (!this.fixing) return;
    this.writer.rewrite(() =>
      applyEdit(this.original, {
        op: "remove",
        test: this.testIndex,
        index: this.first,
      }),
    );
    this.steps = this.first;
    this.normaliser = this.fresh();
  }

  /** The step to repair is code: what it is, with the lines after the first as far to the left as the first */
  public get codeBefore(): string {
    const { start, end } = parseSpec(this.original)[this.testIndex]!.steps[
      this.first
    ]!;
    const indent = indentOf(this.original, start);
    return this.original.slice(start, end).replaceAll(`\n${indent}`, "\n");
  }

  /** What is wrong with `code` in place of the step to repair, undefined when nothing is */
  public codeProblem(
    code: string,
    secrets: readonly string[],
  ): string | undefined {
    return codeProblem(
      this.original,
      this.testIndex,
      this.first,
      code,
      secrets,
    );
  }

  /** Writes `code` in place of the step to repair */
  public putCode(code: string): void {
    this.writer.rewrite(() =>
      replaceWithCode(this.original, this.testIndex, this.first, code),
    );
    this.steps =
      this.first +
      this.parsed().length -
      this.before.length -
      this.after.length;
    this.normaliser = this.fresh();
  }

  /** The step was not repaired: the spec goes back to how it was before the run */
  public putBack(): void {
    this.writer.rewrite(() => this.original);
    this.steps = this.first;
    this.normaliser = this.fresh();
  }

  /** The events written so far */
  public get events(): readonly RecorderEvent[] {
    return this.writer.events;
  }

  private write(event: RecorderEvent): void {
    const source = this.writer.write(event);
    if (event.op === "insert") this.steps++;
    else if (event.op === "remove") this.steps--;
    this.options.onStep?.(event, codeOf(event), source);
  }

  /** Writes what `observation` makes of the spec and returns the events, which hold the statements */
  public observe(observation: Observation): RecorderEvent[] {
    const events = this.normaliser.observe(observation, Date.now());
    for (const event of events) this.write(event);
    return events;
  }

  /** Takes out the last `count` steps (at most the ones written in this run), and the inputs and outputs only they
   * declared, and returns how many steps went */
  public undo(count: number): number {
    const removed = Math.max(0, Math.min(count, this.steps - this.first));
    for (let i = 0; i < removed; i++)
      this.write({ op: "remove", index: this.steps - 1 });
    if (removed > 0) {
      this.writer.rewrite((source) =>
        pruneDeclared(source, this.testIndex, this.declared),
      );
      this.normaliser = this.fresh();
    }
    return removed;
  }

  /** Writes an event a person's recording produced while the agent was not acting (see `rebase`) */
  public external(event: RecorderEvent): void {
    this.write(event);
  }

  /** Starts the agent's own normaliser again after the person's steps: it carries on after the last one */
  public rebase(): void {
    this.normaliser = this.fresh();
  }
}
