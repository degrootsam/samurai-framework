import { CommanderError } from "commander";
import { listTests, runTests, type RunTestsOptions } from "../runner/run.js";
import { parseRunnerFlags, parseRunOverrides } from "./args.js";
import { askEnvironment, Cancelled, showSame } from "./ask.js";
import { offerBrowsers } from "./browser-downloads.js";
import { browsersCommand, installCommand } from "./browsers.js";
import { cloudCommand } from "./cloud.js";
import { readCommandLine, type Invocation } from "./commands.js";
import { ConsoleReporter } from "./console-reporter.js";
import { fixturesCommand } from "./fixtures.js";
import { flowCommand } from "./flow.js";
import { generateCommand } from "./generate.js";
import type { Io } from "./io.js";
import { mcpCommand } from "./mcp.js";
import { migrateProject } from "./migrate.js";
import { planCommand } from "./plan.js";
import { recordCommand } from "./record.js";
import { initCommand } from "./setup.js";
import { matchSpecs } from "./specs.js";

/** The command line as `samurai` runs it. Returns the exit code */
export async function main(argv: string[], io: Io): Promise<number> {
  try {
    const invocation = readCommandLine(argv, io);
    if (!invocation) return 0;
    const { command, values, ignored } = invocation;
    for (const flag of ignored)
      if (command !== "mcp")
        io.err(`--${flag} does nothing in samurai ${command}\n`);
    return await runCommand(
      invocation,
      values.json || values["no-input"] ? withoutQuestions(io) : io,
    );
  } catch (err) {
    // commander has written its message (or the help that was asked for) already
    if (err instanceof CommanderError) return err.exitCode === 0 ? 0 : 2;
    if (err instanceof Cancelled) return 130;
    io.err(`${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }
}

function withoutQuestions(io: Io): Io {
  const { ask: _ask, prompt: _prompt, ...rest } = io;
  return rest;
}

async function runCommand(invocation: Invocation, io: Io): Promise<number> {
  switch (invocation.command) {
    case "run":
    case "list":
      return testsCommand(invocation, io);
    case "record":
      return recordCommand(invocation, io);
    case "plan":
      return planCommand(invocation, io);
    case "generate":
      return generateCommand(invocation, io);
    case "flow":
      return flowCommand(invocation, io);
    case "fixtures":
      return fixturesCommand(invocation, io);
    case "init":
      return initCommand(invocation, io);
    case "install":
      return installCommand(invocation.positionals, io);
    case "browsers":
      return browsersCommand(invocation, io);
    case "mcp":
      return mcpCommand(invocation, io);
    case "cloud":
      return cloudCommand(invocation, io);
    case "migrate":
      return migrateCommand(invocation.positionals[0] ?? ".", io);
  }
}

function migrateCommand(folder: string, io: Io): number {
  const changed = migrateProject(folder);
  for (const file of changed) io.out(`changed ${file}\n`);
  io.out(
    changed.length === 0
      ? "Nothing to change: this project does not use @itmetsam/samurai-framework.\n"
      : "\nNext: install the dependencies again (npm install), so the framework comes from its new name.\n",
  );
  return 0;
}

/** `samurai run` and `samurai list`: the tests the command line selects, run or listed */
async function testsCommand(
  { command, values, positionals, argv = [] }: Invocation,
  io: Io,
): Promise<number> {
  const { group, browsers, files = [], ...flags } = parseRunnerFlags(values);
  const matched = positionals.length > 0 ? await matchSpecs(positionals) : [];
  const selected = [...files, ...matched];
  const asked = await askEnvironment(values, io);
  const options: RunTestsOptions = {
    ...parseRunOverrides(
      asked === undefined ? values : { ...values, env: asked },
      io.env,
    ),
    ...flags,
    ...(group !== undefined && { group }),
    ...(selected.length > 0 && { files: selected }),
    ...(browsers && { browsers }),
  };

  if (command === "list") {
    const tests = await listTests(options);
    if (values.json) io.out(`${JSON.stringify(tests, null, 2)}\n`);
    else
      for (const found of tests)
        io.out(
          `${found.name}${found.modifier ? ` [${found.modifier}${found.reason ? `: ${found.reason}` : ""}]` : ""}\n    ${found.file}\n`,
        );
    return 0;
  }

  if (asked !== undefined) showSame(io, argv, ["-e", asked]);
  await offerBrowsers(browsers, io);
  const human = values.json
    ? undefined
    : new ConsoleReporter({ write: io.out, color: io.color });
  const summary = await runTests({
    ...options,
    ...(io.signal && { signal: io.signal }),
    onEvent: (event) => {
      if (values.json) io.out(`${JSON.stringify(event)}\n`);
      else human?.handle(event);
    },
  });
  return summary.status === "success" ? 0 : 1;
}
