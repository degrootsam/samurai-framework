import type { CommandValues } from "./flags.js";
import { parseCommandLine } from "./parse.js";
import {
  checkBrowserList,
  parseRetries,
  parseShard,
  parseWorkers,
  type ProjectOptions,
  type RunnerOptions,
  type Shard,
} from "../runner/run.js";

/** `firefox` or `chrome` */
type SupportedBrowser = NonNullable<RunnerOptions["browsers"]>[number];

/** The values a command line can override for one run: the environment and the two timeouts */
type EnvAndTimeouts = Pick<
  ProjectOptions,
  "environment" | "timeout" | "expectTimeout"
>;

const valuesOf = (source: string[] | CommandValues): CommandValues =>
  Array.isArray(source) ? parseCommandLine(source).values : source;

/** How the command line says tests are selected and the browser starts */
export interface RunnerFlags {
  headless?: boolean;
  port?: number;
  /** `--workers`: a whole number or a percentage like `50%`, as typed */
  workers?: string;
  /** `--retries`: a whole number from 0, as typed */
  retries?: string;
  /** `--no-quarantine`: failures of quarantined tests fail the run */
  quarantine?: false;
  /** `--shard=current/total`, parsed */
  shard?: Shard;
  grep?: string;
  /** `--group`: one name as typed, or the list when it is repeated */
  group?: string | string[];
  files?: string[];
  /** `--browser`, repeated for more than one; replaces the config's `browsers` for this run */
  browsers?: SupportedBrowser[];
}

/** Reads `--headless`, `--port <n>`, `--workers <n|n%>`, `--retries <n>`, `--no-quarantine`, `--shard <current/total>`, `--grep <text>`, `--group <name>`, `--file <spec>` and `--browser <name>` (all three repeatable) from `argv`, or from values that were parsed already */
export function parseRunnerFlags(
  source: string[] | CommandValues,
): RunnerFlags {
  const values = valuesOf(source);
  const flags: RunnerFlags = {};
  if (values.headless !== undefined) flags.headless = values.headless;
  if (values.port !== undefined) {
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(
        `--port must be a port number between 1 and 65535, got "${values.port}"`,
      );
    }
    flags.port = port;
  }
  if (values.workers !== undefined) {
    parseWorkers(values.workers, "--workers");
    flags.workers = values.workers;
  }
  if (values.retries !== undefined) {
    parseRetries(values.retries, "--retries");
    flags.retries = values.retries;
  }
  if (values["no-quarantine"]) flags.quarantine = false;
  if (values.shard !== undefined)
    flags.shard = parseShard(values.shard, "--shard");
  if (values.grep !== undefined) flags.grep = values.grep;
  if (values.group?.length)
    flags.group = values.group.length === 1 ? values.group[0]! : values.group;
  if (values.file?.length) flags.files = values.file;
  if (values.browser?.length) {
    checkBrowserList(values.browser, "--browser");
    flags.browsers = values.browser as SupportedBrowser[];
  }
  return flags;
}

/** Reads `--env`, `--timeout` and `--expect-timeout` from `argv` (or values parsed already); the environment falls back to SAMURAI_ENV */
export function parseRunOverrides(
  source: string[] | CommandValues,
  env: Partial<NodeJS.ProcessEnv> = {},
): EnvAndTimeouts {
  const values = valuesOf(source);
  const overrides: EnvAndTimeouts = {};
  const environment = values.env ?? env.SAMURAI_ENV;
  if (environment) overrides.environment = environment;
  if (values.timeout !== undefined)
    overrides.timeout = milliseconds("--timeout", values.timeout);
  if (values["expect-timeout"] !== undefined) {
    overrides.expectTimeout = milliseconds(
      "--expect-timeout",
      values["expect-timeout"],
    );
  }
  return overrides;
}

function milliseconds(flag: string, raw: string): number {
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isInteger(value) || value < 0) {
    throw new Error(
      `${flag} must be a whole number of milliseconds, got "${raw}"`,
    );
  }
  return value;
}

/** The test `--test` names: its index in the file, or (a part of) its name */
export function testOf(raw: string): string | number {
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}
