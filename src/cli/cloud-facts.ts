import type { DeclaredFacts } from "../cloud/index.js";
import { loadConfig } from "../project/index.js";
import { listGroups, listTests } from "../runner/run.js";
import { frameworkVersion } from "./version.js";

/**
 * What a publish declares about the project in `projectDir`, read as the desktop app reads it: this framework's
 * version, the environments of the config with their addresses, each group with how many tests it holds, the
 * project's test count and the browsers the config names. The config has no protected mark (the cloud keeps
 * that), so no environment is declared protected. The tests are listed in `environment` (else the config's default,
 * else its first): listing needs one when the config has several.
 */
export async function projectFacts(
  projectDir: string,
  env: Partial<NodeJS.ProcessEnv>,
  environment?: string,
): Promise<DeclaredFacts> {
  const { written } = await loadConfig({
    projectDir,
    env: env as NodeJS.ProcessEnv,
    written: true,
  });
  const listIn =
    environment ??
    written.defaultEnvironment ??
    Object.keys(written.environments ?? {})[0];
  const options = { projectDir, ...(listIn && { environment: listIn }) };
  const found = await listTests(options);
  const groups = await listGroups(options);
  return {
    frameworkVersion: frameworkVersion(),
    environments: Object.entries(written.environments ?? {}).map(
      ([name, e]) => ({ name, baseURL: e.baseURL ?? null, protected: false }),
    ),
    groups: groups.map((g) => ({ name: g.name, tests: g.testIds.length })),
    testCount: found.length,
    browsers: written.browsers ?? [],
  };
}
