import { Command, Option } from "commander";
import { FLAGS, type CommandValues, type FlagName } from "./flags.js";

/** What a command line holds: its flags and its positional arguments */
export interface ParsedCommandLine {
  values: CommandValues;
  positionals: string[];
  /** The command line as typed, the command first */
  argv?: string[];
}

export const FLAG_NAMES = Object.keys(FLAGS) as FlagName[];

/** The commander options of a flag; `--headless` has a `--no-headless` next to it */
export function flagOptions(name: FlagName, help?: string): Option[] {
  const { usage, kind } = FLAGS[name];
  const option = new Option(usage, help ?? FLAGS[name].help);
  if (kind === "list")
    option.argParser((value: string, previous: string[] = []) => [
      ...previous,
      value,
    ]);
  return name === "headless"
    ? [option, new Option("--no-headless").hideHelp()]
    : [option];
}

/** The flags a command line gave a command, by the name they are typed with */
export function commandValues(command: Command): CommandValues {
  const given = command.opts<Record<string, unknown>>();
  const values: Record<string, unknown> = {};
  for (const name of FLAG_NAMES) {
    const value = given[flagOptions(name)[0]!.attributeName()];
    if (name.startsWith("no-")) {
      // commander reads `--no-input` as `input: false`
      if (value === false) values[name] = true;
    } else if (value !== undefined) values[name] = value;
  }
  return values;
}

/** The spellings of the flags that take a value: `-e`, `--env`, ... */
const TAKE_VALUE = new Set(
  FLAG_NAMES.filter((name) => FLAGS[name].kind !== "switch").flatMap((name) =>
    FLAGS[name].usage.split(/[ ,]+/).filter((part) => part.startsWith("-")),
  ),
);

/**
 * Refuses a flag whose value is missing. commander would read `--env --json` as the environment "--json", which is
 * what an empty variable in a script gives; `--env=--json` still passes such a value.
 */
export function refuseMissingValues(argv: readonly string[]): void {
  for (let i = 0; i < argv.length && argv[i] !== "--"; i++) {
    const flag = argv[i]!;
    if (!TAKE_VALUE.has(flag)) continue;
    const next = argv[++i];
    if (next !== undefined && /^-./.test(next))
      throw new Error(
        `${flag} needs a value; if "${next}" is the value, write it as --name=${next}`,
      );
  }
}

/** Flags and positional arguments of a command line, whichever command they are for; an unknown flag is an error */
export function parseCommandLine(argv: string[]): ParsedCommandLine {
  refuseMissingValues(argv);
  const command = new Command()
    .argument("[args...]")
    .helpOption(false)
    .exitOverride()
    .configureOutput({ writeErr: () => undefined });
  for (const name of FLAG_NAMES)
    for (const option of flagOptions(name)) command.addOption(option);
  command.parse(argv, { from: "user" });
  return { values: commandValues(command), positionals: command.args };
}
