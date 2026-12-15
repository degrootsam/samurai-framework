import { leftAllowedOrigins } from "../agent/tools/origin-guard.js";
import { OriginPolicy } from "../agent/tools/origins.js";
import { secretSites } from "../agent/tools/secret-sites.js";
import { ACTION_TIMEOUT, type ToolContext } from "../agent/tools/context.js";
import { Snapshotter } from "../agent/snapshot.js";
import { maskText } from "../config/mask.js";
import {
  launchRecordingBrowser,
  recordingUse,
  prepareRecordingBrowser,
} from "../recorder/session-browser.js";
import { withProject } from "../runner/project.js";
import type { SupportedBrowser } from "../types/browser.js";
import { CodeSink } from "./code-sink.js";
import type { McpOptions } from "./options.js";

/** No one is at a terminal to say yes to a new site: only the sites of the start are allowed */
const NO_ONE_TO_ASK =
  "No one can allow a new site during an MCP session: start samurai mcp with --yes-origin <origin> for each site it may open";

/** The same, for a question of any tool: a new site, or a secret in a field or on a site that is not its own */
const NO_ANSWER = `${NO_ONE_TO_ASK}, --secret-site <NAME=origin> for each site, besides the environment's baseURL, that takes a secret, and --secret-field <css> for each field, besides password fields, that takes one`;

/** What `open_browser` asks for */
interface OpenRequest {
  url?: string | undefined;
  browser?: SupportedBrowser | undefined;
}

/** Settles once: `resolve` and `reject` from outside */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Where the browser starts: the URL asked for (a path against the base URL), else the base URL; refused off the allowed sites */
export function startOf(
  url: string | undefined,
  baseURL: string | undefined,
  origins: OriginPolicy,
): URL | undefined {
  if (url === undefined && baseURL === undefined) return undefined;
  let target: URL;
  try {
    target = new URL(url ?? baseURL!, baseURL);
  } catch {
    throw new Error(
      `"${url}" is not a URL${baseURL === undefined ? " (the environment has no baseURL, so give a whole one)" : " or a path"}`,
    );
  }
  if (!/^https?:$/.test(target.protocol))
    throw new Error(
      `only http and https pages can be opened, not ${target.protocol}`,
    );
  if (!origins.isAllowed(target))
    throw new Error(
      `${target.origin} is not an allowed site (allowed: ${origins.list().join(", ") || "none"}). ${NO_ONE_TO_ASK}`,
    );
  return target;
}

/**
 * The one browser of a server: opened by `open_browser`, closed by `close_browser` or when the server stops. It
 * keeps the project active (config, environment, secrets) while it is open, and gives the agent's tools the
 * context they work in, without a spec file and without a person to ask.
 */
export class BrowserSession {
  private context: ToolContext | undefined;
  private closing: (() => void) | undefined;
  private ended: Promise<unknown> | undefined;

  constructor(private readonly options: McpOptions) {}

  public get isOpen(): boolean {
    return this.context !== undefined;
  }

  /** The tools' context while the browser is open */
  public get tools(): ToolContext | undefined {
    return this.context;
  }

  /** Opens the browser on the start page; answers what is open and the page as text. Throws a sentence when it cannot */
  public async open(request: OpenRequest): Promise<string> {
    if (this.ended)
      throw new Error("a browser is open already: close_browser first");
    const ready = deferred<string>();
    const close = deferred<void>();
    this.closing = () => close.resolve();
    this.ended = withProject(this.options, async (run) => {
      const { baseURL } = run.settings;
      const origins = new OriginPolicy([
        ...(this.options.allowedOrigins ?? []),
        ...(baseURL !== undefined ? [baseURL] : []),
      ]);
      const start = startOf(request.url, baseURL, origins);
      const name = await prepareRecordingBrowser({
        browser: request.browser ?? this.options.browser,
        port: this.options.port,
      });
      const { browser, page } = await launchRecordingBrowser(name, {
        port: this.options.port,
        headless: this.options.headless ?? false,
        // As a new test of the project would run: the config's and the environment's `use`
        use: await recordingUse(),
        baseURL,
      });
      try {
        const context: ToolContext = {
          page,
          browserName: name,
          snapshots: new Snapshotter(page, {
            secretFields: this.options.secretFields ?? [],
          }),
          steps: new CodeSink(baseURL),
          origins,
          secrets: {
            allowed: this.options.secrets ?? [],
            get: (secret) => run.secrets.get(secret),
            sites: secretSites(
              this.options.secretSites,
              baseURL ?? start?.href,
            ),
          },
          vision: true,
          actionTimeout: ACTION_TIMEOUT,
          ask: () => Promise.reject(new Error(NO_ANSWER)),
          finish: () => undefined,
          emit: () => undefined,
          secretOnScreen: false,
          showPage: true,
        };
        if (start) {
          await page.goto(start.href);
          const problem = await leftAllowedOrigins(context, "about:blank");
          if (problem) throw new Error(problem);
        }
        this.context = context;
        const where = start ? await page.url() : "an empty page";
        const opening = start
          ? `\n\nThe page now:\n\n${maskText((await context.snapshots.take()).text)}`
          : "\n\nNo page is open: use navigate with a whole URL.";
        ready.resolve(
          `Opened ${name} on ${where}. Allowed sites: ${origins.list().join(", ") || "none"}. ` +
            `Secrets use_secret may type: ${context.secrets.allowed.join(", ") || "none"}.${opening}`,
        );
        await close.promise;
      } finally {
        this.context = undefined;
        await browser.close().catch(() => undefined);
      }
    });
    this.ended.catch((error: unknown) => ready.reject(error));
    try {
      return await ready.promise;
    } catch (error) {
      this.ended = undefined;
      this.closing = undefined;
      throw error;
    }
  }

  /** Closes the browser; false when none was open */
  public async close(): Promise<boolean> {
    const ended = this.ended;
    if (!ended) return false;
    this.closing?.();
    await ended.catch(() => undefined);
    this.ended = undefined;
    this.closing = undefined;
    return true;
  }
}
