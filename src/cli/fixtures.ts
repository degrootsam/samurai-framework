import { parseRunnerFlags, parseRunOverrides } from "./args.js";
import { askEnvironment } from "./ask.js";
import { helpOf, type Invocation } from "./commands.js";
import type { Io } from "./io.js";
import { painter } from "./paint.js";
import {
  checkFixture,
  listFixtures,
  type FixtureCatalogEntry,
  type FixtureCheckResult,
} from "../runner/run.js";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** `HH:MM:SS` of an epoch time, in the local time zone */
const clock = (at: number) => new Date(at).toTimeString().slice(0, 8);

/** One fixture of `samurai fixtures list`: name and label, kind and scope, then its outputs */
function catalogLines(entry: FixtureCatalogEntry): string {
  const kind = entry.made?.kind ?? "code";
  const scope = `${entry.scope}${entry.auto ? ", auto" : ""}`;
  const outputs = [
    ...(entry.outputs ?? []).map((output) => output.name),
    ...(entry.secretOutputs ?? []).map((name) => `${name} (secret)`),
  ];
  return `${entry.name}${entry.label !== entry.name ? `  ${entry.label}` : ""}\n    ${kind} · ${scope}${outputs.length > 0 ? ` · outputs: ${outputs.join(", ")}` : ""}\n`;
}

/** What `samurai fixtures check` prints: the phases, the outputs (secret ones as dots) and the log */
function checkText(result: FixtureCheckResult, color: boolean): string {
  const paint = painter(color);
  const mark = (status: string) =>
    status === "passed"
      ? paint(32, "✔")
      : status === "failed"
        ? paint(31, "✖")
        : paint(90, "-");
  const { setup, teardown } = result;
  let text = `${mark(result.status)} ${result.name} in ${result.environment}: ${result.status}${result.failedIn ? ` in ${result.failedIn}` : ""} (${seconds(result.durationMs)})\n`;
  text += `  ${mark(setup.status)} setup ${setup.status} (${seconds(setup.durationMs)})${setup.summary ? ` ${setup.summary}` : ""}${setup.error ? `: ${setup.error}` : ""}\n`;
  text += `  ${mark(teardown.status)} teardown ${teardown.status}${teardown.durationMs === undefined ? "" : ` (${seconds(teardown.durationMs)})`}${teardown.summary ? ` ${teardown.summary}` : ""}${teardown.error ? `: ${teardown.error}` : ""}\n`;
  const outputs = [
    ...Object.entries(result.outputs).map(
      ([name, value]) => `${name} = ${JSON.stringify(value)}`,
    ),
    ...result.secretOutputs.map((name) => `${name} = ••••`),
  ];
  if (outputs.length > 0)
    text += `\nOutputs:\n${outputs.map((line) => `  ${line}\n`).join("")}`;
  if (result.network) {
    const { fulfilled, aborted, delayed } = result.network;
    text += `\nNetwork: ${fulfilled} fulfilled, ${aborted} aborted, ${delayed} delayed\n`;
  }
  if (result.har) {
    const { fromFile, notInFile, blocked } = result.har;
    text += `\nNetwork: ${fromFile} from the file, ${notInFile} not in the file (${blocked ? "blocked" : "let through"})\n`;
  }
  if (result.log.length > 0)
    text += `\nLog:\n${result.log.map(({ at, text: line }) => `  ${clock(at)}  ${line}\n`).join("")}`;
  return text;
}

/** `samurai fixtures [list]` and `samurai fixtures check <name>`. Returns the exit code */
export async function fixturesCommand(
  { values, positionals }: Invocation,
  io: Io,
): Promise<number> {
  const [action = "list", name, ...rest] = positionals;
  if (action === "list" && name === undefined) {
    const fixtures = await listFixtures();
    if (values.json) io.out(`${JSON.stringify(fixtures, null, 2)}\n`);
    else if (fixtures.length === 0)
      io.out(
        "No fixtures: list the extended tests in config.fixtures, or make one in the app.\n",
      );
    else for (const entry of fixtures) io.out(catalogLines(entry));
    return 0;
  }
  if (action !== "check" || name === undefined || rest.length > 0) {
    io.err(
      `${action === "check" ? "samurai fixtures check takes one fixture name" : `Unknown: samurai fixtures ${positionals.join(" ")}`}\n\n${helpOf("fixtures")}`,
    );
    return 2;
  }
  const { browsers, headless, port } = parseRunnerFlags(values);
  const asked = await askEnvironment(values, io);
  const result = await checkFixture({
    ...parseRunOverrides(
      asked === undefined ? values : { ...values, env: asked },
      io.env,
    ),
    name,
    headless: headless ?? true,
    ...(browsers?.[0] && { browser: browsers[0] }),
    ...(port !== undefined && { port }),
    ...(io.signal && { signal: io.signal }),
  });
  io.out(
    values.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : checkText(result, io.color),
  );
  return result.status === "passed" ? 0 : 1;
}
