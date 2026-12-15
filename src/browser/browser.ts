import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { DEFAULT_DOWNLOADS_DIR } from "../config/defaults.js";
import type { SupportedBrowser } from "../types/browser.js";
import { projectBrowser } from "../browsers/resolve.js";
import type { BiDiConnector } from "../transport/bidi-connection.js";
import Page from "./page.js";
import {
  chromeEnvOptions,
  launchChrome,
  type BrowserProcess,
} from "./chrome-launch.js";
import { BrowserContext, type ContextHost } from "./browser-context.js";
import type { UserPromptHandler } from "../types/bidi-modules/session.js";
import { validateRuntimeUse } from "./use-commands.js";
import type { RuntimeUseOptions } from "../types/use.js";
import { UseApplier } from "./use-applier.js";
import { PermissionGrants } from "./permission-grants.js";
import type { BrowserPermission } from "../flows/core/permissions.js";
import { warnOnce } from "../logger/warn-once.js";
import type { GroupUse } from "../types/config.js";
import { prepareDownloadsDir, removeIfEmpty } from "./downloads-dir.js";
import { ChromeDownloadFolders } from "./download-folders.js";
import { launchFirefox } from "./launch-firefox.js";
import { watchTabs, type TabWatchHandlers } from "./tab-watch.js";
import {
  defaultLaunchOptions,
  ensureBrowserProfile,
  type BrowserLaunchOptions,
} from "./launch-flags.js";
import { abandonLaunch } from "./session.js";
import { NavigationGuard } from "./navigation-guard.js";
import { navigationPolicy } from "../network/navigation-policy.js";
import type { BiDiCommands } from "../types/bidi.js";
import logger from "../logger/index.js";
import { projectDir, readConfig } from "../config/config.js";
import type {
  CookieFilter,
  PartialCookie,
  PartitionDescriptor,
} from "../types/bidi-modules/storage.js";

export type { BrowserLaunchOptions } from "./launch-flags.js";

/** Time (ms) to wait for Firefox to answer browser.close before killing the process */
const BROWSER_CLOSE_GRACE = 2000;

/** Options of `browser.newContext()` */
export interface ContextOptions extends RuntimeUseOptions {
  acceptInsecureCerts?: boolean;
  /** How this context's pages answer JavaScript dialogs; the session default is to leave them for the framework */
  unhandledPromptBehavior?: UserPromptHandler;
}

export class Browser {
  private browserProc: BrowserProcess;
  private biDiConnector: BiDiConnector;
  private userContexts = new Map<string, BrowserContext>();
  private host: ContextHost;
  /** The browser's own context, the one `Browser.launch`'s page lives in */
  public readonly defaultContext: BrowserContext;
  /** Where downloads are saved; undefined when the browser could not be told (it then uses its own folder) */
  public readonly downloadsDir: string | undefined;
  private exitedPromise: Promise<void> | undefined;
  private downloadFolders: ChromeDownloadFolders | undefined;
  /** The `use` options of the run, once `setUse` has been called: what every context and page gets */
  private use: UseApplier | undefined;
  /** What `use.permissions` grants, once anything asked for a permission */
  private permissions: PermissionGrants | undefined;
  /** The check of top-level navigations, when `SAMURAI_NAVIGATION_HOSTS` asks for one */
  private navigationGuard: NavigationGuard | undefined;

  constructor({
    browserProc,
    biDiConnector,
    downloadsDir,
    downloadFolders,
    navigationGuard,
  }: {
    browserProc: BrowserProcess;
    biDiConnector: BiDiConnector;
    downloadsDir?: string | undefined;
    downloadFolders?: ChromeDownloadFolders | undefined;
    navigationGuard?: NavigationGuard | undefined;
  }) {
    this.navigationGuard = navigationGuard;
    this.downloadFolders = downloadFolders;
    this.browserProc = browserProc;
    this.biDiConnector = biDiConnector;
    this.downloadsDir = downloadsDir;
    this.host = {
      connector: biDiConnector,
      newPage: (options) => this.newPage(options),
      forget: (context) => void this.userContexts.delete(context.id),
    };
    this.defaultContext = new BrowserContext(this.host, "default", true);
  }

  /** Resolves when the browser process has exited, whether `close()` or a person closed it */
  public get exited(): Promise<void> {
    this.exitedPromise ??= new Promise((resolve) => {
      if (this.browserProc.exitCode !== null || this.browserProc.signalCode)
        return resolve();
      this.browserProc.once("exit", () => resolve());
    });
    return this.exitedPromise;
  }

  /**
   * @internal Resolves with the error a test fails with once a navigation was stopped (`SAMURAI_NAVIGATION_MODE=stop`);
   * undefined when navigations are not checked
   */
  public get navigationStopped(): Promise<Error> | undefined {
    return this.navigationGuard?.stopped;
  }

  /**
   * Starts a browser, and gives it with its first page. A run does this for you
   * @param browserName `"firefox"` or `"chrome"`
   * @param signal Stops the launch
   */
  static async launch(
    browserName: SupportedBrowser,
    launchOptions: Partial<BrowserLaunchOptions> = defaultLaunchOptions(
      browserName,
    ),
    /** Aborting kills the browser process and rejects the launch */
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    logger.verbose("Trying to launch browser %s", browserName);
    const resolved = await projectBrowser(browserName);
    logger.debug(
      "Found browser install location at: %s",
      resolved.executablePath,
    );
    ensureBrowserProfile(
      browserName,
      launchOptions.profileDir &&
        path.join(launchOptions.profileDir, "user.js"),
      launchOptions.use,
    );
    const commandTimeout = await readCommandTimeout();

    // Both launchers hand back an open BiDi session: Firefox after session.new, Chrome with the one
    // its chromedriver created
    const { proc, connector } =
      browserName === "chrome"
        ? await launchChrome({
            executablePath: resolved.executablePath,
            driverPath: resolved.driverPath!,
            profileDir:
              launchOptions.profileDir ??
              defaultLaunchOptions("chrome").profileDir,
            headless:
              launchOptions.headless ?? defaultLaunchOptions("chrome").headless,
            ...chromeEnvOptions(),
            commandTimeout,
            use: launchOptions.use,
            signal,
          })
        : await launchFirefox({
            executablePath: resolved.executablePath,
            label: resolved.label,
            launchOptions,
            commandTimeout,
            signal,
          });
    // The launchers stop listening for the abort once the session is open. Until this returns, nobody else
    // holds the browser to close it, so an abort still has to stop it here. Once: a second stop would cut
    // Chrome's short (chromedriver killed while it still quits Chrome)
    let abandoned = false;
    const abandon = () => {
      if (abandoned) return;
      abandoned = true;
      abandonLaunch(proc, connector);
    };
    signal?.addEventListener("abort", abandon, { once: true });
    try {
      const launched = await Browser.attach(proc, connector, browserName);
      signal?.throwIfAborted();
      return launched;
    } catch (err) {
      abandon();
      throw signal?.aborted ? signal.reason : err;
    } finally {
      signal?.removeEventListener("abort", abandon);
    }
  }

  /** Sets up a browser whose BiDi session is open: downloads folder, the first page and what it tracks */
  private static async attach(
    browserProc: BrowserProcess,
    biDiConnector: BiDiConnector,
    browserName: SupportedBrowser,
  ): Promise<{ browser: Browser; page: Page }> {
    biDiConnector.browserName = browserName;
    const downloadsDir = await prepareDownloadsDir(
      biDiConnector,
      path.resolve(
        projectDir(),
        (await readDownloadsDir()) ?? DEFAULT_DOWNLOADS_DIR,
      ),
    );
    // Chrome replaces a file that has the name of a download; this keeps every download
    const downloadFolders =
      browserName === "chrome" && downloadsDir
        ? new ChromeDownloadFolders(biDiConnector, downloadsDir)
        : undefined;
    await downloadFolders?.start();
    // Before the first page loads anything: every top-level navigation of the run is checked
    const policy = navigationPolicy();
    const navigationGuard = policy
      ? await NavigationGuard.start(biDiConnector, policy)
      : undefined;
    const browser = new Browser({
      browserProc,
      biDiConnector,
      downloadsDir,
      downloadFolders,
      navigationGuard,
    });
    logger.verbose("Requesting current browser tree");
    const browserTree = await biDiConnector.send("browsingContext.getTree", {});
    logger.verbose("Received current browser tree");
    logger.debug("Browser tree: ", { browserTree });

    const pageContext = browserTree.contexts[0];

    let page = undefined;

    if (pageContext) {
      page = new Page(biDiConnector, pageContext.context);
      browser.defaultContext.register(page);
    } else {
      page = await browser.newPage({ type: "tab" });
    }
    await page.startTracking();
    return { browser, page };
  }

  /**
   * @internal The runner calls this after launch: the `use` options now apply to the default context and its pages,
   * and to every context and page created later. Options passed to `newContext` win over them.
   */
  public async setUse(
    options: GroupUse,
    projectDir: string,
    /** The run's base URL: its origin is granted `use.permissions` at once */
    baseURL?: string,
  ): Promise<UseApplier> {
    const name = this.biDiConnector.browserName ?? "firefox";
    const applier = new UseApplier(
      this.biDiConnector,
      name,
      options,
      projectDir,
    );
    this.use = applier;
    if (options.permissions?.length)
      await this.grantPermissions(options.permissions, baseURL);
    if (options.permissions?.includes("geolocation") && !options.geolocation)
      warnOnce(
        "use.permissions.geolocation-without-location",
        "use.permissions grants geolocation without a use.geolocation location: the page gets no position (Firefox answers with an error, Chrome never answers)",
      );
    await applier.context(this.defaultContext);
    for (const page of this.defaultContext.pages()) await applier.page(page);
    return applier;
  }

  /**
   * @internal Grants `names` from now on, in every context: to the origin of `baseURL`, to the origins the pages are
   * on, and to each origin a page navigates to, before its document runs (what `use.permissions` does)
   */
  public async grantPermissions(
    names: readonly BrowserPermission[],
    baseURL?: string,
  ): Promise<void> {
    this.permissions ??= new PermissionGrants(this.biDiConnector, (name) =>
      warnOnce(
        `use.permissions.${name}`,
        `use.permissions "${name}" is not supported by this browser: it is ignored`,
      ),
    );
    const contexts = this.contexts();
    const places = await Promise.all(
      contexts.flatMap((context) =>
        context.pages().map(async (page) => ({
          userContext: context.id,
          url: await page.url(),
        })),
      ),
    );
    await this.permissions.add(names, {
      base: baseURL,
      userContexts: contexts.map(({ id }) => id),
      places,
    });
  }

  /** Closes the browser via BiDi browser.close, then makes sure the process has exited */
  public async close() {
    await this.downloadFolders?.dispose();
    if (this.browserProc.exitCode !== null || this.browserProc.signalCode) {
      this.biDiConnector.kill();
      removeIfEmpty(this.downloadsDir);
      return;
    }
    const exited = new Promise((resolve) =>
      this.browserProc.once("exit", resolve),
    );
    // User contexts outlive the browser in its profile unless they are removed
    await Promise.allSettled(
      [...this.userContexts.values()].map((context) => context.close()),
    );
    try {
      // Firefox may exit without answering; a lost reply must not hold up teardown
      await Promise.race([
        this.biDiConnector.send("browser.close", {}),
        sleep(BROWSER_CLOSE_GRACE, undefined, { ref: false }),
      ]);
    } catch {
      // browser may already be shutting down
    }
    this.biDiConnector.kill();
    this.browserProc.kill();
    await exited;
    // A folder nothing was downloaded into would only pile up
    removeIfEmpty(this.downloadsDir);
  }

  /** Alias of close() */
  public async kill() {
    await this.close();
  }

  /**
   * Opens a page
   * @param options.type A tab, or a window of its own
   * @param options.background Leaves the page that is in front there
   * @param options.userContext The id of the context to open it in
   */
  public async newPage({
    type,
    background,
    userContext,
  }: BiDiCommands["browsingContext.create"]["params"]): Promise<Page> {
    const createBrowserContext = await this.biDiConnector.send(
      "browsingContext.create",
      {
        type,
        background,
        userContext,
      },
    );
    logger.debug("Created browsing context", { createBrowserContext });
    const page = new Page(this.biDiConnector, createBrowserContext.context);
    this.contextFor(userContext).register(page);
    await page.startTracking();
    await this.use?.page(page);
    return page;
  }

  /**
   * @internal Follows the tabs and windows the pages open and close, and the HTTP sign-in prompts, for a person who
   * drives a streamed page (`watchTabs`). Resolves with the function that stops watching
   */
  public watchTabs(handlers: TabWatchHandlers): Promise<() => Promise<void>> {
    return watchTabs(
      this.biDiConnector,
      async (context, userContext) => {
        const page = new Page(this.biDiConnector, context);
        this.contextFor(userContext).register(page);
        await page.startTracking();
        await this.use?.page(page);
        return page;
      },
      handlers,
    );
  }

  /**
   * Creates an isolated context: its own cookies, storage and cache. `browser.close()` removes the contexts
   * that are still open, as Firefox would otherwise keep them in its profile.
   * @param options.acceptInsecureCerts Accepts certificates that are not valid
   * @example
   *  const alice = await browser.newContext();
   *  const page = await alice.newPage();
   */
  public async newContext(
    options: ContextOptions = {},
  ): Promise<BrowserContext> {
    const { unhandledPromptBehavior, ...settings } = options;
    const insecure =
      options.acceptInsecureCerts ?? this.use?.acceptInsecureCerts;
    delete (settings as ContextOptions).acceptInsecureCerts;
    // A wrong value must not leave a context behind, so it is refused before one is created
    validateRuntimeUse(settings);
    const { userContext } = await this.biDiConnector.send(
      "browser.createUserContext",
      {
        ...(insecure !== undefined && { acceptInsecureCerts: insecure }),
        ...(unhandledPromptBehavior && { unhandledPromptBehavior }),
      },
    );
    const context = new BrowserContext(this.host, userContext, false);
    this.userContexts.set(userContext, context);
    if (this.use || this.permissions || Object.keys(settings).length > 0) {
      try {
        await this.permissions?.userContext(context.id);
        await this.use?.context(context);
        if (Object.keys(settings).length > 0) await context.use(settings);
      } catch (err) {
        // Firefox keeps a context in its profile until it is removed
        await context.close().catch((closeErr) =>
          logger.debug("Could not remove a context whose settings failed", {
            closeErr,
          }),
        );
        throw err;
      }
    }
    // The option of this context wins over the run's `use.acceptInsecureCerts`
    if (insecure !== undefined)
      context.setRequestDefaults({ ignoreHTTPSErrors: insecure });
    return context;
  }

  /** The default context, then the contexts this browser created that are still open */
  public contexts(): BrowserContext[] {
    return [this.defaultContext, ...this.userContexts.values()];
  }

  private contextFor(userContext: string | undefined): BrowserContext {
    if (userContext === undefined || userContext === "default")
      return this.defaultContext;
    return this.userContexts.get(userContext) ?? this.adopt(userContext);
  }

  /** A user context this browser did not create (Firefox keeps them in its profile): usable, never closed by `close()` */
  private adopt(userContext: string): BrowserContext {
    const context = new BrowserContext(this.host, userContext, false);
    this.userContexts.set(userContext, context);
    return context;
  }

  /**
   * Reads cookies as the browser's protocol gives them. `context.cookies()` is the easier way
   * @param partition Where the cookies are kept apart
   */
  public async getCookie(filter: CookieFilter, partition: PartitionDescriptor) {
    return await this.biDiConnector.send("storage.getCookies", {
      filter,
      partition,
    });
  }

  /**
   * Sets a cookie as the browser's protocol takes it. `context.addCookies()` is the easier way
   * @param cookie.name The name
   * @param cookie.value The value, with its type
   * @param cookie.domain The domain
   * @param cookie.path The path
   * @param cookie.size The size in bytes
   * @param cookie.httpOnly Keeps it from the page's scripts
   * @param cookie.secure Sends it over https only
   * @param cookie.sameSite Whether other sites' requests send it
   * @param partition Where the cookies are kept apart
   */
  public async setCookie(
    cookie: PartialCookie,
    partition?: PartitionDescriptor,
  ) {
    return await this.biDiConnector.send("storage.setCookie", {
      partition,
      cookie,
    });
  }
}

/** The configured downloads folder; a missing or unreadable config falls back to the default */
async function readDownloadsDir() {
  try {
    return await readConfig("downloadsDir");
  } catch (err) {
    logger.debug("Could not read downloadsDir from config, using the default", {
      err,
    });
    return undefined;
  }
}

/** The configured BiDi command timeout; a missing or unreadable config falls back to the connector default */
async function readCommandTimeout() {
  try {
    return (await readConfig("bidi"))?.commandTimeout;
  } catch (err) {
    logger.debug("Could not read bidi config, using defaults", { err });
    return undefined;
  }
}
