import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectDir } from "../../config/config.js";
import { maskText } from "../../config/mask.js";
import { splitFrontMatter } from "./front-matter.js";

/** A plan file may not be larger than this (bytes), for the planner and for `generate --plan` */
export const MAX_PLAN_BYTES = 32 * 1024;

const NONE = "None.";
const TITLE_LENGTH = 80;

/** One step of a plan, with what to check after it */
interface PlanStep {
  text: string;
  expect?: string;
}

/** A plan as `parsePlan` reads it; every part but the steps may be missing in a hand-written file */
interface ParsedPlan {
  title: string;
  goal: string;
  start: string;
  steps: PlanStep[];
  seen: string[];
  notDone: string[];
  /** Every open question, answered or not */
  questions: string[];
  /** Every open question with its answer, if it has one; what `formatPlan` takes back */
  questionList: PlanQuestion[];
  /** The questions that have an `Answer:` line, with the answer; a question with an empty answer is not here */
  answers: { question: string; answer: string }[];
}

/** One line, masked: a new line in a text must not be able to start a heading or a step */
function oneLine(text: string): string {
  return maskText(text).replace(/\s+/g, " ").trim();
}

/** A plan as `formatPlan` writes it and `parsePlan` reads it back */
interface PlanDocument {
  title: string;
  goal: string;
  start: string;
  steps: PlanStep[];
  seen: string[];
  notDone: string[];
  /** An answered question is written with an indented `Answer:` line below it */
  questions: PlanQuestion[];
}

interface PlanQuestion {
  text: string;
  answer?: string;
}

function bullets(items: readonly string[]): string {
  return items.length > 0
    ? items.map((item) => `- ${item}`).join("\n")
    : `- ${NONE}`;
}

/**
 * Writes a plan as Markdown, the format the planner writes and `parsePlan` reads. Every text is masked and made one
 * line. `front` is a raw front matter block (ending with a new line, as `splitFrontMatter` returns it) placed first.
 * Throws when the result is larger than `MAX_PLAN_BYTES`.
 */
export function formatPlan(plan: PlanDocument, front = ""): string {
  const steps = plan.steps.map((step, i) => {
    const expect = step.expect === undefined ? "" : oneLine(step.expect);
    return `${i + 1}. ${oneLine(step.text)}${expect !== "" ? `\n   Expect: ${expect}` : ""}`;
  });
  const questions = plan.questions.map((q) => {
    const answer = q.answer === undefined ? "" : oneLine(q.answer);
    return `- ${oneLine(q.text)}${answer !== "" ? `\n  Answer: ${answer}` : ""}`;
  });
  const text = [
    ...(front === "" ? [] : [front.replace(/\n$/, "")]),
    `# Plan: ${oneLine(plan.title)}`,
    "",
    `Goal: ${oneLine(plan.goal)}`,
    `Start: ${oneLine(plan.start)}`,
    "",
    "## Steps",
    "",
    steps.length > 0 ? steps.join("\n") : `- ${NONE}`,
    "",
    "## Seen on the page",
    "",
    bullets(plan.seen.map(oneLine)),
    "",
    "## Not done",
    "",
    bullets(plan.notDone.map(oneLine)),
    "",
    "## Open questions",
    "",
    questions.length > 0 ? questions.join("\n") : `- ${NONE}`,
    "",
  ].join("\n");
  if (Buffer.byteLength(text) > MAX_PLAN_BYTES)
    throw new Error(
      `the plan file is full (${MAX_PLAN_BYTES / 1024} KB); finish with what it holds, or shorten the next entry`,
    );
  return text;
}

/**
 * A plan file being written. The whole file is written again after every call, so it is valid Markdown with its
 * four headings whenever the run stops. Texts are masked and made one line long.
 */
class PlanFile {
  private readonly steps: PlanStep[] = [];
  private readonly seenItems: string[] = [];
  private readonly notDoneItems: string[] = [];
  private readonly questionItems: PlanQuestion[] = [];

  constructor(
    public readonly file: string,
    private readonly goal: string,
    private start: string,
    private readonly given = "",
  ) {}

  /** The title, which is also what the run reports as the name of the test: the given one, else the goal's start */
  public get title(): string {
    if (this.given !== "") return this.given;
    const first = this.goal.slice(0, TITLE_LENGTH).trim();
    return first.length < this.goal.length ? `${first}…` : first;
  }

  public get count(): number {
    return this.steps.length;
  }

  /** The front matter the file has now (the app may change it while the plan is written); kept as it is */
  private frontMatter(): string {
    try {
      return splitFrontMatter(readFileSync(this.file, "utf8")).front;
    } catch {
      return "";
    }
  }

  private render(front: string): string {
    return formatPlan(
      {
        title: this.title,
        goal: this.goal,
        start: this.start,
        steps: this.steps,
        seen: this.seenItems,
        notDone: this.notDoneItems,
        questions: this.questionItems,
      },
      front,
    );
  }

  /** Writes the file; refuses, and keeps the file as it was, when it would pass the size limit */
  private save(): void {
    const text = this.render(this.frontMatter());
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, text);
  }

  private add<T>(list: T[], item: T): void {
    list.push(item);
    try {
      this.save();
    } catch (error) {
      list.pop();
      throw error;
    }
  }

  /** Appends a step and returns its number */
  public addStep(text: string, expect?: string): number {
    const step: PlanStep = { text: oneLine(text) };
    const wanted = expect === undefined ? "" : oneLine(expect);
    if (wanted !== "") step.expect = wanted;
    this.steps.push(step);
    try {
      this.save();
    } catch (error) {
      this.steps.pop();
      throw error;
    }
    return this.steps.length;
  }

  /** Names the page the plan starts on, once the browser is there */
  public setStart(url: string): void {
    this.start = oneLine(url);
    this.save();
  }

  public seen(text: string): void {
    this.add(this.seenItems, oneLine(text));
  }

  public notDone(text: string): void {
    this.add(this.notDoneItems, oneLine(text));
  }

  public question(text: string): void {
    this.add(this.questionItems, { text: oneLine(text) });
  }

  /** Writes the answer to the question asked last with this text */
  public answer(question: string, answer: string): void {
    const text = oneLine(question);
    const item = [...this.questionItems].reverse().find((q) => q.text === text);
    if (!item || oneLine(answer) === "") return;
    item.answer = oneLine(answer);
    try {
      this.save();
    } catch (error) {
      delete item.answer;
      throw error;
    }
  }

  /** Writes the first version of the file */
  public create(): void {
    this.save();
  }
}

export type { PlanFile, ParsedPlan, PlanDocument, PlanQuestion };

/** Starts a plan file: the headings are written at once. An existing file is an error unless `force` is set */
export function createPlan(input: {
  goal: string;
  /** The plan's title; empty or missing: made from the goal */
  title?: string;
  start: string;
  out: string;
  force?: boolean;
}): PlanFile {
  const file = path.resolve(projectDir(), input.out);
  if (existsSync(file) && input.force !== true)
    throw new Error(
      `createPlan(): ${file} already exists; pass force (--force) to replace it`,
    );
  const plan = new PlanFile(
    file,
    oneLine(input.goal),
    oneLine(input.start),
    oneLine(input.title ?? ""),
  );
  plan.create();
  return plan;
}

const HEADING = /^##\s+(.*?)\s*$/;
const STEP = /^\s*\d+\.\s+(.*)$/;
const BULLET = /^\s*[-*]\s+(.*)$/;
const EXPECT = /^\s+Expect:\s*(.*)$/i;
const ANSWER = /^\s+Answer:\s*(.*)$/i;
const FIELD = /^(Goal|Start):\s*(.*)$/i;

type Section = "steps" | "seen" | "notDone" | "questions" | "other";

function sectionOf(heading: string): Section {
  const name = heading.toLowerCase();
  if (name === "steps") return "steps";
  if (name.startsWith("seen")) return "seen";
  if (name === "not done") return "notDone";
  if (name.startsWith("open question")) return "questions";
  return "other";
}

/**
 * Reads a plan, the one `createPlan` wrote or one a person edited. A leading front matter block is ignored. Blank lines, a missing title, missing sections
 * and `None.` placeholders are fine. Only the `## Steps` heading is needed.
 */
export function parsePlan(text: string): ParsedPlan {
  const plan: ParsedPlan = {
    title: "",
    goal: "",
    start: "",
    steps: [],
    seen: [],
    notDone: [],
    questions: [],
    questionList: [],
    answers: [],
  };
  let section: Section | undefined;
  let hasSteps = false;
  let body: string;
  try {
    body = splitFrontMatter(text).body;
  } catch (error) {
    throw new Error(`parsePlan(): ${(error as Error).message}`);
  }
  for (const line of body.split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    if (heading) {
      section = sectionOf(heading[1]!);
      if (section === "steps") hasSteps = true;
      continue;
    }
    if (line.trim() === "") continue;
    if (section === undefined) {
      const title = /^#\s+(?:Plan:\s*)?(.*)$/i.exec(line);
      const field = FIELD.exec(line);
      if (title && plan.title === "") plan.title = title[1]!.trim();
      else if (field)
        plan[field[1]!.toLowerCase() as "goal" | "start"] = field[2]!.trim();
      continue;
    }
    if (section === "other") continue;
    if (section === "steps") {
      const last = plan.steps[plan.steps.length - 1];
      const step = STEP.exec(line);
      const expect = EXPECT.exec(line);
      if (step) plan.steps.push({ text: step[1]!.trim() });
      else if (last && expect) last.expect = expect[1]!.trim();
      else if (last && !BULLET.test(line) && /^\s/.test(line))
        last.text = `${last.text} ${line.trim()}`;
      continue;
    }
    const answer = section === "questions" ? ANSWER.exec(line) : null;
    const asked = plan.questions[plan.questions.length - 1];
    if (answer) {
      const text = answer[1]!.trim();
      if (asked !== undefined && text !== "") {
        plan.answers.push({ question: asked, answer: text });
        plan.questionList[plan.questionList.length - 1]!.answer = text;
      }
      continue;
    }
    const item = BULLET.exec(line)?.[1]?.trim();
    if (item !== undefined && item !== NONE) {
      plan[section].push(item);
      if (section === "questions") plan.questionList.push({ text: item });
    }
  }
  if (!hasSteps)
    throw new Error('parsePlan(): the plan has no "## Steps" heading');
  return plan;
}
