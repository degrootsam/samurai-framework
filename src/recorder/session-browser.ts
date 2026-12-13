import { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { ensureWarm } from "../browser/warm-up.js";
import { projectDir, readConfig } from "../config/config.js";
import { browsersFor } from "../config/browsers-for.js";
import logger from "../logger/index.js";
import { DEFAULT_PORT } from "../runner/ports.js";
import { loadSpecs } from "../runner/select.js";
import { effectiveUse } from "../runner/use-options.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { GroupUse } from "../types/config.js";

interface BrowserChoice {
  browser?: SupportedBrowser | undefined;
  port?: number | undefined;
  signal?: AbortSignal | undefined;
}

/**
 * The browser a recording uses: the one asked for, else the first of the project's (recording in two browsers at
 * once makes no sense). A fresh build is started once first, so a missing browser or a slow first start stops
 * the recording before the spec is touched.
 */
export async function prepareRecordingBrowser(
  options: BrowserChoice,
): Promise<SupportedBrowser> {
  const name =
    options.browser ??
    browsersFor({ project: await readConfig("browsers") })[0]!;
  await ensureWarm(
    name,
    { port: options.port ?? DEFAULT_PORT },
    options.signal,
  );
  options.signal?.throwIfAborted();
  return name;
}

/** A test the spec file already has */
export interface ExistingTest {
  /** The spec file, absolute */
  file: string;
  /** The test's full name */
  name: string;
}

/**
 * The `use` options a recording's browser gets, as a run would give them: config `use`, then the environment's,
 * then, for a test the file already has, its `test.use()` calls. No group: a recording is not for one. A spec that
 * cannot be loaded (or does not register the test) records with the config's and environment's options, and says so.
 */
export async function recordingUse(test?: ExistingTest): Promise<GroupUse> {
  if (test === undefined) return effectiveUse();
  try {
    const { all } = await loadSpecs([test.file]);
    const found = all.find(({ name }) => name === test.name);
    if (found) return await effectiveUse(found);
    logger.warn(
      `The spec file does not register "${test.name}": recording without its test.use() options`,
    );
  } catch (err) {
    logger.warn(
      `The spec file could not be loaded: recording without its test.use() options (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  return effectiveUse();
}

/**
 * Opens the browser of `prepareRecordingBrowser` with the `use` options of `recordingUse`, applied as in a run: at
 * launch and to every context and page
 */
export async function launchRecordingBrowser(
  name: SupportedBrowser,
  options: BrowserChoice & {
    headless: boolean;
    use: GroupUse;
    /** Its origin gets `use.permissions` at once */
    baseURL?: string | undefined;
  },
): Promise<{ browser: Browser; page: Page }> {
  const launched = await Browser.launch(
    name,
    {
      port: options.port ?? DEFAULT_PORT,
      headless: options.headless,
      use: options.use,
    },
    options.signal,
  );
  // An empty `use` leaves the browser exactly as it was, as in a run
  if (Object.keys(options.use).length > 0) {
    try {
      await launched.browser.setUse(options.use, projectDir(), options.baseURL);
    } catch (err) {
      await launched.browser.close().catch(() => undefined);
      throw err;
    }
  }
  return launched;
}
