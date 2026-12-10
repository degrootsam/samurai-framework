import { existsSync, readFileSync } from "node:fs";
import { recordSpec } from "../recorder/index.js";
import { parseSpec, stepToSource } from "../steps/index.js";
import { parseRunnerFlags, parseRunOverrides, testOf } from "./args.js";
import type { ParsedCommandLine } from "./parse.js";
import { askEnvironment, choices, showSame } from "./ask.js";
import { offerBrowsers } from "./browser-downloads.js";
import type { Io } from "./io.js";
import { specFiles, specToWrite } from "./specs.js";

type RecordOptions = Parameters<typeof recordSpec>[0];
type RecordResult = Awaited<ReturnType<typeof recordSpec>>;

/** Prints a recording for a person, or as JSON lines, while it happens; counts the steps written */
function recordingPrinter(io: Io, json: boolean) {
  let count = 0;
  let state: "recording" | "paused" = "recording";
  let toolbarWarned = false;
  const handlers: Pick<
    RecordOptions,
    "onStarted" | "onStatus" | "onMissingFile" | "onEvent"
  > = {
    onStarted: () => {
      if (!json)
        io.out(
          "Recording. Alt+click an element to assert on it. Press Stop in the toolbar, Ctrl+C or close the window to stop.\n",
        );
    },
    onStatus: (status) => {
      if (json) return;
      if (!status.toolbar && !toolbarWarned) {
        toolbarWarned = true;
        io.out(
          "The toolbar couldn’t load on this page. Alt+click still records assertions.\n",
        );
      }
      if (status.state !== state) {
        state = status.state;
        io.out(state === "paused" ? "Paused\n" : "Recording\n");
      }
    },
    onMissingFile: (_file, text) => {
      if (!json) io.out(`${text}\n`);
    },
    onEvent: (event) => {
      if (json) return void io.out(`${JSON.stringify(event)}\n`);
      if (event.op === "remove") {
        count--;
        return void io.out(
          `  - step ${event.index + 1} (the click that opened the file picker)\n`,
        );
      }
      io.out(
        `  ${event.op === "insert" ? "+" : "~"} ${stepToSource(event.step)}\n`,
      );
      if (event.op === "insert") count++;
    },
  };
  return { handlers, steps: () => count };
}

/** What is left to do after a recording: the steps written, secrets to set, files to add, notes on the files folder */
function summarise(io: Io, result: RecordResult, steps: number): void {
  io.out(
    `\nRecorded ${steps} ${steps === 1 ? "step" : "steps"} into "${result.test}" in ${result.file}\n`,
  );
  if (result.unsetSecrets.length > 0) {
    io.out(
      `Set ${result.unsetSecrets.map((name) => `SAMURAI_SECRET_${name}`).join(", ")} (environment variable or .env.<environment>) before running it.\n`,
    );
  }
  if (result.missingFiles.length > 0) {
    io.out(
      `Add ${result.missingFiles.map((f) => f.path).join(", ")} before running it (or use generatedFile).\n`,
    );
  }
  const hasFiles = result.files.length + result.missingFiles.length > 0;
  const folder = result.filesFolder === "" ? "." : result.filesFolder;
  if (hasFiles && result.filesIgnored)
    io.out(`${folder}/ is ignored by git; CI won’t have these files.\n`);
  if (hasFiles && result.firstFiles)
    io.out(
      `Recorded files are stored in ${folder}/ and committed with your tests.\n`,
    );
}

/** What to record into: the spec file, and the test in it (a new one when `create`) */
interface Target {
  file: string;
  test?: string | number;
  create?: string;
}

const NEW = "new";

/** Asks which spec file to record into, or the name of a new one */
async function askFile(io: Io): Promise<string> {
  if (!io.ask)
    throw new Error(
      'Which spec? For example: samurai record login "signs in" (add a test to login.spec.ts)',
    );
  const specs = await specFiles();
  const picked =
    specs.length === 0
      ? NEW
      : await io.ask.select("Which spec file?", [
          ...choices(specs),
          { value: NEW, label: "+ a new file" },
        ]);
  return picked === NEW
    ? specToWrite(await io.ask.text("Name of the new file", "login"), io)
    : picked;
}

/** Asks which test of `file` to record into, or the title of a new one. A file with one test needs no question */
async function askTest(
  file: string,
  io: Io,
  fileAsked: boolean,
): Promise<Omit<Target, "file">> {
  const tests = existsSync(file) ? parseSpec(readFileSync(file, "utf8")) : [];
  // The recorder says what is missing when nobody can be asked
  if (!io.ask || (tests.length === 1 && !fileAsked)) return {};
  const picked =
    tests.length === 0
      ? NEW
      : await io.ask.select("Which test?", [
          ...tests.map(({ name }, index) => ({
            value: String(index),
            label: name,
          })),
          { value: NEW, label: "+ a new test" },
        ]);
  return picked === NEW
    ? { create: await io.ask.text("Title of the new test", "signs in") }
    : { test: Number(picked) };
}

export async function recordTarget(
  { values, positionals, argv = [] }: ParsedCommandLine,
  io: Io,
): Promise<Target> {
  const [name, title, ...more] = positionals;
  if (more.length > 0)
    throw new Error(
      `A recording has one spec and one title; put a title of several words in quotes: samurai record ${name} "${[title, ...more].join(" ")}"`,
    );
  const create = values.new ?? title;
  if (title !== undefined && (values.test ?? values.new) !== undefined)
    throw new Error("Give the title or --test or --new, not two of them");
  const file =
    name === undefined ? await askFile(io) : await specToWrite(name, io);
  if (create !== undefined || values.test !== undefined)
    return {
      file,
      ...(create !== undefined && { create }),
      ...(values.test !== undefined && { test: testOf(values.test) }),
    };
  const chosen = await askTest(file, io, name === undefined);
  const added = [
    ...(name === undefined ? [file] : []),
    ...(chosen.create !== undefined ? [chosen.create] : []),
    ...(chosen.test !== undefined ? ["--test", String(chosen.test)] : []),
  ];
  if (!values.json) showSame(io, argv, added);
  return { file, ...chosen };
}

/** `samurai record [spec] [title]`: records into a spec file and prints what happened. Returns the exit code */
export async function recordCommand(
  parsed: ParsedCommandLine,
  io: Io,
): Promise<number> {
  const { values } = parsed;
  const at = values.at === undefined ? undefined : Number(values.at);
  if (at !== undefined && (!Number.isInteger(at) || at < 0))
    throw new Error(`--at must be a step number, got "${values.at}"`);
  const flags = parseRunnerFlags(values);
  if (flags.headless === true)
    throw new Error(
      "--headless: a recording needs a window; the recorder never runs without one",
    );
  if (flags.browsers && flags.browsers.length > 1)
    throw new Error("--browser: a recording uses one browser");
  const target = await recordTarget(parsed, io);
  const environment = await askEnvironment(values, io);
  await offerBrowsers(flags.browsers, io, 1);
  const printer = recordingPrinter(io, values.json === true);
  const result = await recordSpec({
    ...parseRunOverrides(values, io.env),
    ...(environment !== undefined && { environment }),
    ...target,
    ...(at !== undefined && { at }),
    ...(values.url !== undefined && { url: values.url }),
    headless: false,
    ...(flags.port !== undefined && { port: flags.port }),
    ...(flags.browsers && { browser: flags.browsers[0]! }),
    ...(io.signal && { signal: io.signal }),
    ...printer.handlers,
  });
  if (!values.json) summarise(io, result, printer.steps());
  return 0;
}
