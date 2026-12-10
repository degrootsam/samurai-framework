import { loadConfig } from "../project/index.js";
import type { CommandValues } from "./flags.js";
import type { Io } from "./io.js";

export interface Choice {
  value: string;
  label: string;
}

/** Asks the person at the terminal for what a command line left out. Ctrl+C throws `Cancelled` */
export interface Ask {
  /** `example` is shown in grey; with `enter: "accepts"` pressing Enter answers it */
  text: (
    question: string,
    example?: string,
    enter?: "accepts",
  ) => Promise<string>;
  select: (question: string, choices: Choice[]) => Promise<string>;
  confirm: (question: string) => Promise<boolean>;
}

/** The person pressed Ctrl+C at a question: nothing was started */
export class Cancelled extends Error {}

const choice = (value: string): Choice => ({ value, label: value });

/** Choices that are shown as they are */
export const choices = (values: readonly string[]): Choice[] =>
  values.map(choice);

/** An argument as it is typed in a shell */
export function quoted(argument: string): string {
  if (/^[\w./:@%+=,-]+$/.test(argument)) return argument;
  return /["$`\\!]/.test(argument)
    ? `'${argument.replaceAll("'", "'\\''")}'`
    : `"${argument}"`;
}

/** Says which command line does the same without the questions */
export function showSame(
  io: Io,
  argv: readonly string[],
  added: readonly string[],
): void {
  if (added.length > 0)
    io.out(`Same as: samurai ${[...argv, ...added].map(quoted).join(" ")}\n`);
}

/** The environment to use when the config has several, none is the default and none was given; undefined otherwise */
export async function askEnvironment(
  values: CommandValues,
  io: Io,
): Promise<string | undefined> {
  if (!io.ask || values.env !== undefined || io.env.SAMURAI_ENV)
    return undefined;
  const config = await loadConfig({ env: io.env }).catch(() => undefined);
  if (!config?.environmentProblem || config.defaultEnvironment !== undefined)
    return undefined;
  return io.ask.select(
    "Which environment?",
    choices(Object.keys(config.environments)),
  );
}
