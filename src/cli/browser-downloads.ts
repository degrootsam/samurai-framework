import {
  browsersCacheDir,
  browserStatus,
  installBrowser,
  PINNED,
  type ManagedBrowser,
  type StoreOptions,
} from "../browsers/index.js";
import { loadConfig } from "../project/index.js";
import type { Io } from "./io.js";

/** Where the builds are; the cache folder follows `io.env` */
export function storeOf(io: Io, options: StoreOptions = {}): StoreOptions {
  return {
    ...options,
    cacheDir: options.cacheDir ?? browsersCacheDir(io.env),
  };
}

/** Downloads browsers and shows how far it is */
export async function downloadBrowsers(
  io: Io,
  targets: ManagedBrowser[],
  store: StoreOptions,
) {
  const baseUrl = io.env.SAMURAI_BROWSERS_BASE_URL;
  if (baseUrl) io.out(`Downloading from ${baseUrl}\n`);
  for (const name of targets) {
    const label = PINNED[name].label;
    let shown = -1;
    const exe = await installBrowser(name, {
      ...store,
      onProgress: (done, total) => {
        const percent = total > 0 ? Math.floor((done / total) * 100) : 0;
        if (io.color) {
          io.out(`\r${label}: ${percent}%`);
        } else if (
          percent >= shown + 10 ||
          (percent === 100 && shown !== 100)
        ) {
          shown = percent;
          io.out(`${label}: ${percent}%\n`);
        }
      },
    });
    if (io.color) io.out("\n");
    io.out(`${label} installed at ${exe}\n`);
  }
}

/**
 * Offers to download the browsers a run needs and that are not installed: `wanted` (from the command line), else
 * those of the config. Nothing happens when nobody can be asked; the run then says which browser is missing.
 */
export async function offerBrowsers(
  wanted: readonly ManagedBrowser[] | undefined,
  io: Io,
  /** How many of the browsers the command uses */
  count = Infinity,
): Promise<void> {
  if (!io.ask) return;
  const config = await loadConfig({ env: io.env }).catch(() => undefined);
  const needed = (wanted ?? config?.browsers ?? []).slice(0, count);
  const store = storeOf(io);
  for (const status of await browserStatus({ ...store, env: io.env })) {
    if (status.override || status.state !== "missing") continue;
    if (!needed.includes(status.name)) continue;
    if (await io.ask.confirm(`${status.label} is not installed. Download it?`))
      await downloadBrowsers(io, [status.name], store);
  }
}
