import type Page from "../browser/page.js";
import { generatedFile } from "../browser/generated-files.js";
import { maskText } from "../config/mask.js";
import { stepToSource } from "../steps/emit.js";
import { locatorFromSpec } from "../steps/build.js";
import { keptByPattern } from "../steps/pattern.js";
import type { FileEntry, Step, TextValue } from "../steps/model.js";
import type { SupportedBrowser } from "../types/browser.js";

/** What replaying steps needs from the run: where values come from and how long an action may wait */
export interface ReplayContext {
  /** Time (ms) an action waits for its element */
  timeout: number;
  /** The browser the page is in: a step limited to other browsers is skipped, as the test skips it */
  browserName: SupportedBrowser;
  /** The environment's variables, by name (`env.NAME` in a spec) */
  variables: Readonly<Record<string, string | number | boolean>>;
  /** The value of a secret in the run's environment; undefined when it has none. Never shown or sent anywhere */
  secret(name: string): string | undefined;
  /** The test's declared inputs with their defaults, by name */
  inputs: Readonly<Record<string, string>>;
  /** The values of the custom fixtures set up for the test, by name: steps read their outputs (`order.id`) */
  fixtures?: Readonly<Record<string, unknown>>;
  /** Called before each step that is replayed, with its 1-based number, the total and its statement */
  onStep?(n: number, total: number, text: string): void;
  /** Called with what each `store` step stored (secrets masked) */
  onStored?(name: string, value: string): void;
}

/** Step kinds that only check or save evidence: replay skips them, the page is not changed by them */
const SKIPPED: ReadonlySet<Step["kind"]> = new Set([
  "expect",
  "expectPage",
  "saveOutput",
  "screenshot",
]);

/** What the replayed `store` steps stored, by variable name */
type Stored = Map<string, string>;

/** Whether replay leaves the step out: a check, evidence, or a step the spec limits to other browsers */
const skips = (step: Step, browser: SupportedBrowser) =>
  SKIPPED.has(step.kind) ||
  (step.kind !== "custom" &&
    !!step.browsers?.length &&
    !step.browsers.includes(browser));

function textOf(value: TextValue, ctx: ReplayContext, stored: Stored): string {
  switch (value.kind) {
    case "variable": {
      const found = stored.get(value.name);
      if (found === undefined)
        throw new Error(`${value.name} is not stored by an earlier step`);
      return found;
    }
    case "literal":
      return value.value;
    case "env": {
      const found = ctx.variables[value.name];
      if (found === undefined)
        throw new Error(`env.${value.name} is not defined`);
      return String(found);
    }
    case "secret": {
      const found = ctx.secret(value.name);
      if (found === undefined || found === "")
        throw new Error(`secrets.${value.name} has no value`);
      return found;
    }
    case "input": {
      const found = ctx.inputs[value.name];
      if (found === undefined)
        throw new Error(`inputs.${value.name} is not declared by the test`);
      return found;
    }
    case "fixture":
      return fixtureOutput(value, ctx);
  }
}

/** The output `order.id` of a fixture set up for the test, as text */
function fixtureOutput(
  { fixture, path }: { fixture: string; path: string },
  ctx: ReplayContext,
): string {
  let found: unknown = ctx.fixtures?.[fixture];
  for (const key of path.split("."))
    found =
      typeof found === "object" && found !== null
        ? (found as Record<string, unknown>)[key]
        : undefined;
  if (found === undefined || found === null)
    throw new Error(`${fixture}.${path} has no value: is ${fixture} set up?`);
  return String(found);
}

function filesOf(files: readonly FileEntry[]) {
  return files.map((file) =>
    "path" in file
      ? file.path
      : generatedFile({
          name: file.generate.name,
          size: file.generate.size,
          ...(file.generate.type !== undefined && {
            type: file.generate.type,
          }),
        }),
  );
}

/** What a `store` step stores: what it reads, through its pattern as its statement applies it */
async function storedValue(
  page: Page,
  step: Extract<Step, { kind: "store" }>,
  ctx: ReplayContext,
): Promise<string> {
  return keptByPattern(await readStored(page, step, ctx), step.pattern) ?? "";
}

/** What a `store` step reads from the page; an element's read that gives nothing stores "" */
async function readStored(
  page: Page,
  step: Extract<Step, { kind: "store" }>,
  ctx: ReplayContext,
): Promise<string> {
  const { source } = step;
  if (!("locator" in source))
    return source.from === "url" ? page.url() : page.title();
  const locator = locatorFromSpec(page, source.locator);
  await locator.waitFor({ state: "attached", timeout: ctx.timeout });
  const read =
    "attribute" in source
      ? await locator.getAttribute(source.attribute)
      : source.from === "text"
        ? await locator.innerText()
        : await locator.inputValue();
  return read ?? "";
}

async function perform(
  page: Page,
  step: Step,
  ctx: ReplayContext,
  stored: Stored,
): Promise<void> {
  const options = { timeout: ctx.timeout };
  switch (step.kind) {
    case "goto":
      await page.goto(
        typeof step.url === "string"
          ? step.url
          : step.url.parts
              .map((part) =>
                typeof part === "string"
                  ? part
                  : "variable" in part
                    ? textOf(
                        { kind: "variable", name: part.variable },
                        ctx,
                        stored,
                      )
                    : "fixture" in part
                      ? fixtureOutput(part, ctx)
                      : textOf({ kind: "env", name: part.env }, ctx, stored),
              )
              .join(""),
      );
      return;
    case "click":
      return locatorFromSpec(page, step.locator).click(options);
    case "check":
    case "uncheck":
    case "hover":
    case "dblclick":
    case "clear":
      return locatorFromSpec(page, step.locator)[step.kind](options);
    case "selectOption":
      await locatorFromSpec(page, step.locator).selectOption(
        step.option,
        options,
      );
      return;
    case "fill":
      return locatorFromSpec(page, step.locator).fill(
        textOf(step.value, ctx, stored),
        options,
      );
    case "press":
      return locatorFromSpec(page, step.locator).press(step.key, options);
    case "waitForNetworkIdle":
      await page.waitForNetworkIdle();
      return;
    case "waitForTimeout":
      return page.waitForTimeout(step.ms);
    case "setInputFiles":
      return locatorFromSpec(page, step.locator).setInputFiles(
        filesOf(step.files),
        options,
      );
    case "dropFiles":
      return locatorFromSpec(page, step.locator).dropFiles(
        filesOf(step.files),
        options,
      );
    case "store": {
      const value = await storedValue(page, step, ctx);
      stored.set(step.name, value);
      ctx.onStored?.(step.name, maskText(value));
      return;
    }
    default:
      throw new Error("cannot be replayed");
  }
}

/**
 * A failure while replaying the steps of an existing test, before the agent wrote anything. `step` is the 1-based
 * number of the step that failed or cannot be replayed; the message is the text the run reports ("step 2 (...) failed")
 */
export class ReplayError extends Error {
  constructor(
    message: string,
    readonly step?: number,
    /** Why the step failed, without the step itself ("secrets.TEST_CARD has no value"); secrets masked */
    readonly reason?: string,
  ) {
    super(message);
  }
}

/** The first lines of an error message, without a long call log */
function reasonOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .slice(0, 3)
    .join(" ");
}

/**
 * Plays typed steps on the live page, in order and without a model: the actions (`goto`, `click`, `fill`, `press`,
 * `selectOption`, `check`, `uncheck`, `hover`, `dblclick`, `clear`, `setInputFiles`, `dropFiles`), the waits and the
 * `store` steps, whose variables the later steps read.
 * Assertions and evidence (`expect`, `expectPage`, `saveOutput`, `screenshot`) are skipped: they do not change the
 * page. So is a step the spec limits to other browsers than `ctx.browserName`. A `custom` step is code the framework cannot play, so it stops the replay. A step that fails throws an
 * error naming its number and statement, with secret values masked. The test's fixtures are set up before it.
 */
export async function replaySteps(
  page: Page,
  steps: readonly Step[],
  ctx: ReplayContext,
): Promise<void> {
  const custom = steps.findIndex((step) => step.kind === "custom");
  if (custom >= 0)
    throw new ReplayError(
      `step ${custom + 1} is custom code and cannot be replayed`,
      custom + 1,
      "custom code cannot be replayed",
    );
  const stored: Stored = new Map();
  for (const [index, step] of steps.entries()) {
    const n = index + 1;
    const text = stepToSource(step);
    if (skips(step, ctx.browserName)) continue;
    ctx.onStep?.(n, steps.length, text);
    try {
      await perform(page, step, ctx, stored);
    } catch (error) {
      throw new ReplayError(
        maskText(`step ${n} (${text}) failed: ${reasonOf(error)}`),
        n,
        maskText(reasonOf(error)),
      );
    }
  }
}
