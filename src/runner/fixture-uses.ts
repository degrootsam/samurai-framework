import { glob, readFile } from "node:fs/promises";
import path from "node:path";
import { projectConfig } from "../config/config.js";
import { DEFAULT_SRC_DIR, DEFAULT_TEST_MATCH } from "../config/defaults.js";
import { mergeFixtureUse } from "../config/fixture-use.js";
import type { FlowFile } from "../flows/core/index.js";
import { parseSpec } from "../steps/parse.js";
import type { SamuraiTestConfig } from "../types/config.js";
import { realPath, resolveGroups, testId, toPosix } from "./groups.js";
import type { ProjectOptions } from "./project.js";
import { projectFixtureCatalog } from "./project-fixtures.js";

/** What uses one fixture */
export interface FixtureUses {
  /** The tests that get it: their own `use.fixtures` attaches it, their function destructures it or a group attaches it */
  /** `file` is relative to `srcDir`, with `/` separators, as `FoundTest.relativeFile` */
  tests: { id: string; file: string; name: string }[];
  /** The groups whose `use.fixtures` attaches it */
  groups: string[];
  /** The ids of the flows with a test node, or a group node, that runs a test that uses it */
  flows: string[];
  /** Every test gets it: it is `auto`, or the config's own `use.fixtures` attaches it */
  auto: boolean;
}

/** A test as its spec file reads, without importing it */
interface ReadTest {
  id: string;
  file: string;
  relativeFile: string;
  name: string;
  /** `use.fixtures` of its own options: attached (`true`) or turned off (`false`) */
  own: Record<string, boolean>;
  /** The names its function destructures */
  destructured: string[];
}

/** The tests of the project's spec files, read with the step codec; a test the codec cannot read is left out */
async function readTests(srcDir: string): Promise<ReadTest[]> {
  const files: string[] = [];
  for await (const entry of glob(DEFAULT_TEST_MATCH, { cwd: srcDir }))
    files.push(entry);
  const tests: ReadTest[] = [];
  for (const entry of files.sort()) {
    const file = path.join(srcDir, entry);
    const relativeFile = toPosix(entry);
    for (const parsed of parseSpec(await readFile(file, "utf8")))
      tests.push({
        id: testId(relativeFile, parsed.name),
        file,
        relativeFile,
        name: parsed.name,
        own: parsed.use?.fixtures ?? {},
        destructured: parsed.fixtures?.names ?? [],
      });
  }
  return tests;
}

/** The project's flows; one that cannot be read is passed over (the flow screens say what is wrong with it) */
async function readFlows(projectDir: string): Promise<FlowFile[]> {
  // Loaded when asked for: the flow runner is built on the runner
  const { listFlows, readFlow } = await import("../flows/run/files.js");
  const flows: FlowFile[] = [];
  for (const id of await listFlows(projectDir))
    flows.push(
      ...(await readFlow(projectDir, id).then(
        (f) => [f],
        () => [],
      )),
    );
  return flows;
}

const attaches = (use: object | undefined, name: string) =>
  mergeFixtureUse(use ? [use] : []).fixtures[name] === true;

/**
 * Which tests, groups and flows use each fixture of the project, read from the spec files (with the step codec, not
 * imported), the config's groups and the flow files. Environments are not counted.
 */
async function fixtureUsesOf(
  config: SamuraiTestConfig,
  projectDir: string,
): Promise<Record<string, FixtureUses>> {
  const catalog = projectFixtureCatalog(config, projectDir);
  const srcDir = realPath(
    path.resolve(projectDir, config.srcDir ?? DEFAULT_SRC_DIR),
  );
  const tests = await readTests(srcDir);
  const groups = resolveGroups(
    config,
    tests.map(({ relativeFile, name }) => ({ file: relativeFile, name })),
    projectDir,
    srcDir,
  );
  const flows = await readFlows(projectDir);
  const uses: Record<string, FixtureUses> = {};
  for (const entry of catalog) {
    const { name } = entry;
    const attaching = (config.groups ?? []).filter((group) =>
      attaches(group.use, name),
    );
    const viaGroup = new Set(
      groups
        .filter((group) => attaching.some((one) => one.name === group.name))
        .flatMap((group) => group.testIds),
    );
    const using = tests.filter(
      (test) =>
        test.own[name] !== false &&
        (test.own[name] === true ||
          test.destructured.includes(name) ||
          viaGroup.has(test.id)),
    );
    const ids = new Set(using.map((test) => test.id));
    const groupTests = (group: string) =>
      groups.find((one) => one.name === group)?.testIds ?? [];
    uses[name] = {
      tests: using.map(({ id, relativeFile, name: title }) => ({
        id,
        file: relativeFile,
        name: title,
      })),
      groups: attaching.map((group) => group.name),
      flows: flows
        .filter((flow) =>
          flow.nodes.some(
            ({ ref }) =>
              (ref?.testId !== undefined && ids.has(ref.testId)) ||
              (ref?.group !== undefined &&
                groupTests(ref.group).some((id) => ids.has(id))),
          ),
        )
        .map((flow) => flow.id),
      auto: entry.auto || attaches(config.use, name),
    };
  }
  return uses;
}

/**
 * Which tests, groups and flows use each fixture of the project, keyed by fixture name, without running or importing
 * anything. A test uses a fixture its own `use.fixtures` attaches, its function destructures or one of its groups
 * attaches (unless the test turns it off with `false`); a group uses the fixtures its `use.fixtures` attaches; a flow
 * uses the fixtures of the tests its test and group nodes run. Environments are not counted. `auto` is true for a
 * fixture every test gets.
 * @param options The project: `projectDir` (default the working directory) or `config`
 */
export async function fixtureUses(
  options: ProjectOptions = {},
): Promise<Record<string, FixtureUses>> {
  return fixtureUsesOf(
    await projectConfig(options),
    path.resolve(options.projectDir ?? process.cwd()),
  );
}
