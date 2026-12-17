import { Command } from "commander";
import { FLAGS, type FlagName } from "./flags.js";
import { refuseUnknownOption } from "./cloud-args.js";
import type { Io } from "./io.js";
import {
  commandValues,
  FLAG_NAMES,
  flagOptions,
  refuseMissingValues,
  type ParsedCommandLine,
} from "./parse.js";
import { frameworkVersion } from "./version.js";

interface CommandDefinition {
  summary: string;
  /** What follows `samurai <command>` in the help */
  usage: string;
  /** The flags the command uses, in the order the help lists them. Any other flag is accepted and does nothing */
  flags: readonly FlagName[];
  /** Flags that work and that the help leaves out: the older spelling of another one */
  older?: readonly FlagName[];
  /** The command's own words for a flag */
  help?: Partial<Record<FlagName, string>>;
  /** Text under the flags */
  notes: string;
}

const SELECT = ["env", "grep", "group", "browser", "file"] as const;
const RUN = [
  "headless",
  "workers",
  "retries",
  "timeout",
  "expect-timeout",
  "port",
] as const;
const AGENT = [
  "env",
  "url",
  "model",
  "browser",
  "headless",
  "secret",
  "secret-site",
  "secret-field",
  "pictures",
  "yes-origin",
  "max-steps",
  "port",
  "json",
  "no-input",
] as const;

/** The commands, in the order the help lists them */
export const COMMANDS = {
  run: {
    summary: "run the tests (the default command)",
    usage: "[file...] [options]",
    flags: [...SELECT, ...RUN, "no-quarantine", "shard", "json", "no-input"],
    help: { json: "one JSON event per line" },
    notes: `A file is a part of a spec file’s path: "samurai run login" runs tests/login.spec.ts.

Exit code: 0 when no test failed, 1 when one did, 2 for a usage or configuration error. A failure of a test in samurai.quarantine.json does not count.`,
  },
  list: {
    summary: "list the tests without running them",
    usage: "[file...] [options]",
    flags: [...SELECT, "json", "no-input"],
    help: { json: "one JSON array" },
    notes: `A file is a part of a spec file’s path, as in samurai run.`,
  },
  record: {
    summary: "open a browser and record what you do into a spec file",
    usage: "[spec] [title] [options]",
    flags: [
      "new",
      "test",
      "at",
      "env",
      "url",
      "browser",
      "port",
      "json",
      "no-input",
    ],
    help: {
      new: "the same as [title]: add a test, or record into the one with this title",
      test: "record into this test; not needed when the file has one",
      json: "one JSON event per line",
    },
    notes: `"samurai record login "signs in"" records into login.spec.ts in the test folder.
Stop with Ctrl+C, the toolbar’s Stop or by closing the window.`,
  },
  plan: {
    summary: "let an AI agent explore a page and write a test plan",
    usage: '["goal"] [options]',
    flags: ["out", "force", ...AGENT],
    help: { json: "one JSON event per line" },
    notes: `It asks before it sends a form. Next: samurai generate <the plan file>.

Exit code: 0 when the agent finished, 1 when it stopped early or failed, 2 for a usage or configuration error.`,
  },
  generate: {
    summary: "let an AI agent write a test, from a goal or a plan file",
    usage: '["goal" | <plan.md>] [options]',
    flags: [
      "file",
      "new",
      "test",
      "at",
      "plan",
      "no-verify",
      "ask-before-send",
      ...AGENT,
    ],
    older: ["continue-at"],
    help: {
      file: "the spec file to write into (default: named after the goal)",
      new: "the title of the new test (default: the goal)",
      at: "with --test: replay the first n steps, then write the agent’s after them",
      json: "one JSON event per line",
    },
    notes: `Keys: ANTHROPIC_API_KEY, OPENAI_API_KEY, or SAMURAI_AI_API_KEY with SAMURAI_AI_BASE_URL for openai-compatible.

Exit code: 0 when the agent finished, 1 when it stopped early or failed, 2 for a usage or configuration error.`,
  },
  flow: {
    summary: "list, check and run the flows in ./flows",
    usage: "<flow...> | list | check [flow...] | run <flow...> [options]",
    flags: ["all", "env", ...RUN, "allow-unsupported", "json", "no-input"],
    help: {
      json: "JSON lines when it runs, else one array",
    },
    notes: `A flow is an id (flows/<id>.flow.json) or a path to a .flow.json file. Each run writes result/flows/<id>.json.

  samurai flow checkout       run a flow (the same as: samurai flow run checkout)
  samurai flow run --all      run every flow
  samurai flow check          check every flow without running it

Exit code: 0 when it passed, 1 when a node failed, 2 for a usage, configuration or flow-file error.`,
  },
  fixtures: {
    summary: "list the project’s fixtures, or check one",
    usage: "[list] | check <name> [options]",
    flags: ["env", "browser", "headless", "port", "json", "no-input"],
    help: {
      browser: "firefox or chrome (default: the config’s first)",
      headless: "check without a window, the default (--no-headless: with one)",
      json: "one JSON value",
    },
    notes: `  samurai fixtures                    the fixtures: name, label, kind, scope, outputs
  samurai fixtures check order -e staging
                                      set the fixture up and tear it down once, and print
                                      its outputs (secret ones as ••••) and what it did

Exit code: 0 when the check passed, 1 when it failed, 2 for a usage or configuration error.`,
  },
  init: {
    summary: "set up a project: config, an example test, .env.example",
    usage: "[folder] [options]",
    flags: ["url", "yes", "no-input"],
    help: { url: "the address of the site to test" },
    notes: "It never overwrites a file.",
  },
  install: {
    summary: "download the browsers of the config (or the ones you name)",
    usage: "[firefox] [chrome]",
    flags: [],
    notes: "To list or remove browsers: samurai browsers.",
  },
  browsers: {
    summary: "list, install and remove the browsers SAMURAI launches",
    usage: "[list | install [name] | uninstall <name>] [options]",
    flags: ["build", "unused"],
    notes: `  samurai browsers                        the pinned browsers and every build in the cache
  samurai browsers install [name]         download firefox, chrome or all (the default)
  samurai browsers uninstall <name>       remove the pinned build
  samurai browsers uninstall --unused     remove the builds this version doesn’t pin`,
  },
  mcp: {
    summary:
      "serve the project to an AI client (Claude Code, Cursor, ...) over MCP",
    usage: "[options]",
    flags: [
      "env",
      "browser",
      "headless",
      "secret",
      "secret-site",
      "secret-field",
      "yes-origin",
      "timeout",
      "expect-timeout",
      "port",
    ],
    help: {
      browser: "the browser open_browser starts (default: the config’s first)",
    },
    notes:
      "It talks over stdin and stdout and never asks a question. Set ai.secrets, ai.secretSites and ai.origins in the config instead of typing them.",
  },
  cloud: {
    summary:
      "publish the tests to the SAMURAI cloud and run them there, from CI",
    usage: "publish | run --env <name> [options]",
    flags: [
      "env",
      "group",
      "browser",
      "runs-on",
      "publish",
      "wait",
      "commit",
      "ref",
      "ci-url",
    ],
    help: {
      env: "the environment to run on (required for run)",
      group: "only the tests of this group",
      browser: "chrome or firefox (default chrome); repeatable",
    },
    notes: `  samurai cloud publish                         publish the tests from this folder
  samurai cloud run --env staging --publish --wait
                                                publish, run on staging and wait for the result

Set SAMURAI_TOKEN to a project API token (Settings › API tokens) and SAMURAI_SERVER to the cloud’s
address (default https://app.samuraitesting.com). The commit, branch and job link of GitLab CI and
GitHub Actions are sent by themselves.

Exit codes: 0 passed (or queued, without --wait) · 1 a test failed · 2 a mistake: nothing ran · 3 the run didn’t finish.`,
  },
  migrate: {
    summary:
      "move a project from @itmetsam/samurai-framework to @revektory/samurai-framework",
    usage: "[folder]",
    flags: [],
    notes: "",
  },
} as const satisfies Record<string, CommandDefinition>;

export type CommandName = keyof typeof COMMANDS;

/** A command line, read: which command, with what */
export interface Invocation extends ParsedCommandLine {
  command: CommandName;
  /** Flags that were given and that the command does not use */
  ignored: FlagName[];
}

const ROOT_HELP = `
Run it in the project folder, the one holding samurai.config.ts. "samurai" alone runs the tests;
"samurai help <command>" shows a command’s options.

Examples:
  samurai run login -e staging       run login.spec.ts on staging
  samurai record login "signs in"    record a test into login.spec.ts
  samurai generate "sign in"         let an AI agent write a test
`;

/** The `samurai` command and its subcommands; `onCommand` gets the one that was typed */
function program(
  write: Pick<Io, "out" | "err">,
  onCommand: (invocation: Invocation) => void,
): Command {
  const root = new Command("samurai")
    .description("samurai: browser tests over WebDriver BiDi")
    .usage("[command] [options]")
    .version(`${frameworkVersion()}`, "-v, --version", "show the version")
    .helpOption("-h, --help", "show this help")
    .helpCommand("help [command]", "show the help of a command")
    .addHelpText("after", ROOT_HELP)
    .configureHelp({ subcommandTerm: (command) => command.name() })
    .configureOutput({ writeOut: write.out, writeErr: write.err })
    .exitOverride()
    .showHelpAfterError("(samurai --help lists the commands and options)");
  for (const [name, definition] of Object.entries(COMMANDS) as [
    CommandName,
    CommandDefinition,
  ][]) {
    const command = root
      .command(name)
      .summary(definition.summary)
      .description(
        definition.summary.charAt(0).toUpperCase() +
          definition.summary.slice(1),
      )
      .usage(definition.usage)
      .argument("[args...]")
      .configureHelp({ visibleArguments: () => [] })
      .addHelpText("after", definition.notes ? `\n${definition.notes}` : "");
    for (const flag of definition.flags)
      for (const option of flagOptions(flag, definition.help?.[flag]))
        command.addOption(option);
    const unused = FLAG_NAMES.filter(
      (flag) => !definition.flags.includes(flag),
    );
    for (const flag of unused)
      for (const option of flagOptions(flag))
        command.addOption(option.hideHelp());
    command.action(() => {
      const values = commandValues(command);
      onCommand({
        command: name,
        values,
        positionals: command.args,
        ignored: unused.filter(
          (flag) =>
            values[flag] !== undefined && !definition.older?.includes(flag),
        ),
      });
    });
  }
  return root;
}

/**
 * Reads a command line. Returns undefined when it only asked for help or the version, which is then written to
 * `io.out`. A mistake is written to `io.err` by commander, which throws a `CommanderError`.
 */
export function readCommandLine(
  argv: string[],
  io: Pick<Io, "out" | "err">,
): Invocation | undefined {
  const first = argv[0];
  // `samurai`, `samurai --grep x`: run is the default command
  const bare =
    first === undefined ||
    (first.startsWith("-") &&
      !["-h", "--help", "-v", "--version"].includes(first));
  const typed = bare ? ["run", ...argv] : argv;
  let invocation: Invocation | undefined;
  const root = program(io, (read) => (invocation = { ...read, argv: typed }));
  refuseMissingValues(typed);
  if (typed[0] === "cloud")
    refuseUnknownOption(typed.slice(1), flagsOf("cloud"));
  root.parse(typed, { from: "user" });
  return invocation;
}

/** The help of `samurai <command>`, or of `samurai` */
export function helpOf(name?: CommandName): string {
  let text = "";
  const write = { out: (t: string) => void (text += t), err: () => undefined };
  const root = program(write, () => undefined);
  const command = name ? root.commands.find((c) => c.name() === name)! : root;
  command.outputHelp();
  return text;
}

/** The flags a command's help lists, as typed (`--env`) */
export function flagsOf(name: CommandName): string[] {
  return COMMANDS[name].flags.map(
    (flag) => FLAGS[flag].usage.match(/--[a-z-]+/)![0],
  );
}
