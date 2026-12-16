import path from "node:path";
import type { SamuraiTestConfig } from "../types/config.js";
import type { FixtureDef, FixtureLayers } from "./fixture-defs.js";
import { readFixtureFiles, type FixtureFile } from "./fixture-files.js";
import { authFixture } from "./fixture-auth.js";
import { networkFixture } from "./fixture-network.js";
import {
  fixtureCatalog,
  layersOf,
  type FixtureCatalogEntry,
} from "./fixture-registry.js";

/** Where the app keeps the fixtures it makes, when the config does not say */
const DEFAULT_FIXTURES_DIR = "fixtures";

/** The fixtures of a project: the code ones of `config.fixtures` and the app-made ones of its fixture files */
export interface ProjectFixtures {
  /** Every fixture by name, with the definitions it was built from (the last one wins) */
  layers: FixtureLayers;
  /** The app-made ones, by name */
  files: ReadonlyMap<string, FixtureFile>;
}

/** The fixture a file stands for */
function definitionOf(file: FixtureFile): FixtureDef {
  switch (file.kind) {
    case "network":
      return networkFixture(file);
    case "auth":
      return authFixture(file);
  }
}

/**
 * Reads the project's fixtures without running anything. Throws for a fixture file that is broken and for a name
 * that a fixture file and `config.fixtures` both define.
 */
export function readProjectFixtures(
  config: SamuraiTestConfig,
  projectDir: string,
): ProjectFixtures {
  const layers = new Map<string, readonly FixtureDef[]>();
  for (const test of config.fixtures ?? [])
    for (const [name, defs] of layersOf(test) ?? []) layers.set(name, defs);
  const dir = path.resolve(
    projectDir,
    config.fixturesDir ?? DEFAULT_FIXTURES_DIR,
  );
  const files = new Map<string, FixtureFile>();
  for (const file of readFixtureFiles(dir)) {
    if (layers.has(file.name))
      throw new Error(
        `fixture "${file.name}" is defined twice: in config.fixtures and in ${path.basename(file.file)}`,
      );
    layers.set(file.name, [definitionOf(file)]);
    files.set(file.name, file);
  }
  return { layers, files };
}

let active: ProjectFixtures | undefined;

/** Makes `fixtures` the ones every test of this process can use; `undefined` when the run ends */
export function setProjectFixtures(
  fixtures: ProjectFixtures | undefined,
): void {
  active = fixtures;
}

/** The fixtures of the active project, if a run has read them */
export const activeProjectFixtures = (): ProjectFixtures | undefined => active;

/**
 * The fixtures a test can use: the project's, then the ones of the `test.extend()` it was made with, whose
 * definitions win for a name both have. `undefined` when there are none at all.
 */
export function fixtureLayersOf(test: {
  /** What `test.extend()` made: `FixtureLayers`, typed loosely where tests are declared */
  extension?: ReadonlyMap<string, readonly unknown[]>;
}): FixtureLayers | undefined {
  const own = test.extension as FixtureLayers | undefined;
  const project = active?.layers;
  if (!project || project.size === 0) return own;
  if (!own) return project;
  return new Map([...project, ...own]);
}

/**
 * The catalog of every fixture of a project, code ones first, read without running anything. Throws as
 * `fixtureCatalog` and `readProjectFixtures` do.
 */
export function projectFixtureCatalog(
  config: SamuraiTestConfig,
  projectDir: string,
): FixtureCatalogEntry[] {
  const code = fixtureCatalog(config.fixtures ?? []);
  const { files } = readProjectFixtures(config, projectDir);
  return [
    ...code,
    ...[...files.values()].map((file): FixtureCatalogEntry => {
      const { deps, outputs = [] } = definitionOf(file);
      const shown = outputs.filter((output) => !output.secret);
      return {
        name: file.name,
        label: file.label ?? file.name,
        ...(file.icon !== undefined && { icon: file.icon }),
        ...(file.description !== undefined && {
          description: file.description,
        }),
        scope: "test",
        auto: false,
        overridesBuiltIn: false,
        dependencies: deps,
        ...(shown.length > 0 && { outputs: shown }),
        made: {
          kind: file.kind,
          file: path.relative(projectDir, file.file).split(path.sep).join("/"),
        },
        ...(file.off.length > 0 && { off: [...file.off] }),
      };
    }),
  ];
}
