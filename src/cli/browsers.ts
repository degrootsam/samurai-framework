import {
  browserStatus,
  isManagedBrowser,
  listInstalled,
  MANAGED_BROWSERS,
  PINNED,
  uninstallBrowser,
  type ManagedBrowser,
  type StoreOptions,
} from "../browsers/index.js";
import { downloadBrowsers, storeOf } from "./browser-downloads.js";
import { loadConfig } from "../project/index.js";
import { helpOf } from "./commands.js";
import type { ParsedCommandLine } from "./parse.js";
import type { Io } from "./io.js";

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

class UnknownBrowser extends Error {}

function names(arg: string | undefined): ManagedBrowser[] {
  if (arg === undefined || arg === "all") return [...MANAGED_BROWSERS];
  if (!isManagedBrowser(arg)) throw new UnknownBrowser(arg);
  return [arg];
}

async function list(io: Io, store: StoreOptions) {
  for (const s of await browserStatus({ ...store, env: io.env })) {
    const state = s.override
      ? `uses ${s.override.path} (${s.override.from === "env" ? "environment variable" : "samurai.config.ts"})`
      : s.state === "installed"
        ? "installed"
        : s.state === "missing"
          ? "not installed"
          : "no download for this computer";
    io.out(`${s.label.padEnd(36)} ${state}\n`);
  }
  const other = listInstalled(store).filter((b) => !b.pinned);
  if (other.length > 0) {
    io.out("\nOther builds in the cache:\n");
    for (const b of other)
      io.out(`  ${b.name} ${b.buildId}  ${formatBytes(b.sizeBytes)}\n`);
  }
}

/** `samurai install [name...]`: downloads the named browsers, or those of the config */
export async function installCommand(
  positionals: readonly string[],
  io: Io,
  options: StoreOptions = {},
): Promise<number> {
  let targets: ManagedBrowser[];
  try {
    targets =
      positionals.length > 0
        ? [...new Set(positionals.flatMap(names))]
        : // Outside a project, or with a config that cannot be read: every browser
          ((await loadConfig().catch(() => undefined))?.browsers ??
          names(undefined));
  } catch (error) {
    return unknownBrowser(error, io);
  }
  await downloadBrowsers(io, targets, storeOf(io, options));
  return 0;
}

function unknownBrowser(error: unknown, io: Io): number {
  if (!(error instanceof UnknownBrowser)) throw error;
  io.err(
    `Unknown browser "${error.message}". Choose firefox, chrome or all.\n`,
  );
  return 1;
}

/** `samurai browsers …`; `options` is for tests. The cache folder follows `io.env` */
export async function browsersCommand(
  { values, positionals }: ParsedCommandLine,
  io: Io,
  options: StoreOptions = {},
): Promise<number> {
  const store = storeOf(io, options);
  const [sub = "list", target] = positionals;
  try {
    if (sub === "list") {
      await list(io, store);
      return 0;
    }
    if (sub === "install") {
      await downloadBrowsers(io, names(target), store);
      return 0;
    }
    if (sub === "uninstall") {
      if (values.unused) {
        for (const b of listInstalled(store).filter((b) => !b.pinned)) {
          uninstallBrowser(b.name, b.buildId, store);
          io.out(`removed ${b.name} ${b.buildId}\n`);
        }
        io.out(
          "Projects on other framework versions may still use the removed builds.\n",
        );
        return 0;
      }
      if (target === undefined || target === "all") {
        io.err(`Which browser?\n\n${helpOf("browsers")}`);
        return 2;
      }
      const [name] = names(target);
      uninstallBrowser(name!, values.build, store);
      io.out(`removed ${name} ${values.build ?? PINNED[name!].buildId}\n`);
      return 0;
    }
    io.err(`Unknown browsers command "${sub}"\n\n${helpOf("browsers")}`);
    return 2;
  } catch (e) {
    return unknownBrowser(e, io);
  }
}
