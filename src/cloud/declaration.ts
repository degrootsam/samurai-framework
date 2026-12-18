import type { ManifestEntry, ProjectFile } from "./archive.js";
import { isFlowFile, isScanned, scanUsage } from "./secrets-scan.js";

/** What a publish says about the project besides its files: what its config and its tests hold */
export interface DeclaredFacts {
  frameworkVersion: string;
  environments: { name: string; baseURL: string | null; protected: boolean }[];
  groups: { name: string; tests: number }[];
  testCount: number;
  browsers: string[];
}

/** Where a version or a run came from in CI: the commit, its branch or tag, and the CI job's page; each part only when known */
export interface CiContext {
  commit?: string;
  ref?: string;
  url?: string;
}

/** The body of `PUT .../snapshots/:sha` */
export interface Declaration {
  size: number;
  frameworkVersion: string;
  files: ManifestEntry[];
  environments: { name: string; baseURL: string | null; protected: boolean }[];
  groups: string[];
  flows: string[];
  groupTests?: Record<string, number>;
  browsers?: string[];
  testCount: number;
  secretsUsed: string[];
  secretsUsedCounts: Record<string, { files: number; flows: number }>;
  /** Sent by a publish from CI (`samurai cloud publish`) */
  ci?: CiContext;
}

const isHttp = (value: string | null): value is string => {
  if (!value) return false;
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** The flow ids a project holds: `flows/<id>.flow.json` */
export const flowIdsOf = (paths: string[]): string[] =>
  paths.filter(isFlowFile).map((p) => p.slice(6, -".flow.json".length));

/**
 * What the publish says about the version: the files, the environments with their addresses and whether each is protected, the groups
 * with how many tests each holds, the project's test count, the browsers `samurai.config.ts` names (the cloud's runners have Chrome and
 * Firefox) and the secrets the tests read. `groupTests`, `testCount` and `browsers` are what the web Schedules editor shows
 * ("Regression group · 48 tests", "Chrome, Firefox · from the published version").
 */
export function buildDeclaration(input: {
  archiveSize: number;
  manifest: ManifestEntry[];
  read: { file: ProjectFile; body: Buffer }[];
  facts: DeclaredFacts;
}): Declaration {
  const { facts } = input;
  const text = (f: { file: ProjectFile; body: Buffer }) => ({
    path: f.file.path,
    text: f.body.toString("utf8"),
  });
  const used = scanUsage(
    input.read.filter((f) => isScanned(f.file.path)).map(text),
    input.read.filter((f) => isFlowFile(f.file.path)).map(text),
  );
  const browsers = [...new Set(facts.browsers)];
  const groupTests = Object.fromEntries(
    facts.groups.map((g) => [g.name, g.tests]),
  );
  return {
    size: input.archiveSize,
    frameworkVersion: facts.frameworkVersion,
    files: input.manifest,
    environments: facts.environments.map((e) => ({
      name: e.name,
      baseURL: isHttp(e.baseURL) ? e.baseURL : null,
      protected: e.protected,
    })),
    groups: facts.groups.map((g) => g.name),
    flows: flowIdsOf(input.manifest.map((m) => m.path)),
    ...(facts.groups.length > 0 && { groupTests }),
    ...(browsers.length > 0 && { browsers }),
    testCount: facts.testCount,
    secretsUsed: used.names,
    secretsUsedCounts: used.counts,
  };
}
