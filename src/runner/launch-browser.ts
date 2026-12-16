import { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { ensureWarm } from "../browser/warm-up.js";
import { projectDir, readConfig } from "../config/config.js";
import { browsersFor } from "../config/browsers-for.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { GroupUse } from "../types/config.js";
import { DEFAULT_PORT } from "./ports.js";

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
