import { spawn } from "node:child_process";
import EventEmitter from "node:events";
import { mkdirSync, readlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import logger from "../logger/index.js";
import { BiDiConnector } from "../transport/bidi-connection.js";
import type { UseOptions } from "../types/use.js";
import { sessionCapabilities } from "./session-capabilities.js";

/** What `Browser` needs of the thing it launched: the browser process, or for Chrome the chromedriver in front of it */
export interface BrowserProcess {
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  once(event: "exit", listener: (...args: any[]) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

interface ChromeLaunch {
  executablePath: string;
  driverPath: string;
  profileDir: string;
  headless: boolean;
  /** Keep Chrome's own sandbox on (`SAMURAI_CHROME_SANDBOX=1`). Off by default: Chrome refuses to start sandboxed as root and in containers without user namespaces */
  sandbox?: boolean | undefined;
  /**
   * Send all of Chrome's traffic through this proxy (`SAMURAI_CHROME_PROXY`, e.g. `http://127.0.0.1:41237`), the
   * loopback addresses included (Chrome otherwise goes to `localhost` directly). Firefox has its own variable,
   * `SAMURAI_FIREFOX_PROXY` (launch-flags.ts)
   */
  proxy?: string | undefined;
  commandTimeout: number | undefined;
  /** The `use` options that are fixed when the browser starts */
  use?: UseOptions | undefined;
  signal?: AbortSignal | undefined;
}

/** The launch options the environment sets: `SAMURAI_CHROME_SANDBOX=1` and `SAMURAI_CHROME_PROXY` */
export const chromeEnvOptions = (
  env: Readonly<Record<string, string | undefined>> = process.env,
): Pick<ChromeLaunch, "sandbox" | "proxy"> => ({
  sandbox: env.SAMURAI_CHROME_SANDBOX === "1",
  proxy: env.SAMURAI_CHROME_PROXY?.trim() || undefined,
});

export const chromeFlags = ({
  headless,
  profileDir,
  sandbox,
  proxy,
}: Pick<
  ChromeLaunch,
  "headless" | "profileDir" | "sandbox" | "proxy"
>): string[] => [
  ...(sandbox ? [] : ["--no-sandbox"]),
  ...(proxy
    ? [`--proxy-server=${proxy}`, "--proxy-bypass-list=<-loopback>"]
    : []),
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-search-engine-choice-screen",
  `--user-data-dir=${profileDir}`,
  // Headless Chrome draws 15 px classic scrollbars inside the viewport; Firefox headless overlays them
  ...(headless ? ["--headless=new", "--hide-scrollbars"] : []),
];

/**
 * Chrome's content settings for the permissions `use.permissions` names, all at "ask" (3), where Firefox starts too.
 * The profile chromedriver starts allows geolocation by default, and Chrome then asks its network location service for
 * the computer's real position; a test should only get a permission it was given, and only the location it set.
 */
const ASK = 3;
const permissionPrefs = Object.fromEntries(
  [
    "geolocation",
    "notifications",
    "media_stream_camera",
    "media_stream_mic",
    "clipboard",
  ].map((setting) => [
    `profile.default_content_setting_values.${setting}`,
    ASK,
  ]),
);

/** The capabilities chromedriver gets: a classic session that also opens a BiDi socket */
export const chromeCapabilities = (launch: ChromeLaunch) => ({
  capabilities: {
    alwaysMatch: {
      browserName: "chrome",
      webSocketUrl: true,
      ...sessionCapabilities(launch.use).alwaysMatch,
      "goog:chromeOptions": {
        binary: launch.executablePath,
        args: chromeFlags(launch),
        prefs: permissionPrefs,
      },
    },
  },
});

/** Another Chrome has the profile open: a second one would wait for it until the start timeout */
export class ChromeProfileInUseError extends Error {
  constructor(
    readonly profileDir: string,
    readonly pid: number,
  ) {
    super(
      `Chrome is already running on the profile ${profileDir} (process ${pid}). Close that Chrome, or end the process if a previous run left it behind.`,
    );
    this.name = "ChromeProfileInUseError";
  }
}

/**
 * The process of a Chrome that has `profileDir` open, if there is one. Chrome marks a profile it uses with a
 * `SingletonLock` link named `<host>-<pid>` and removes it when it closes; a link left by a process that is gone, or
 * by another computer sharing the folder, does not count. Windows keeps no such link: nothing is found there.
 */
export function chromeUsingProfile(
  profileDir: string,
  host: string = os.hostname(),
  alive: (pid: number) => boolean = isAlive,
): number | undefined {
  let target: string;
  try {
    target = readlinkSync(path.join(profileDir, "SingletonLock"));
  } catch {
    return undefined;
  }
  const match = /^(.*)-(\d+)$/.exec(target);
  if (!match || match[1] !== host) return undefined;
  const pid = Number(match[2]);
  return alive(pid) ? pid : undefined;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // No permission to signal it still means it exists
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Chrome speaks BiDi through its chromedriver: this starts one, asks it for a session with `webSocketUrl`, and
 * connects to the socket it hands back. The session exists when this resolves, so there is no `session.new`.
 * The returned process handle ends when the chromedriver does or the socket drops (a person closed the window).
 */
export async function launchChrome(
  launch: ChromeLaunch,
): Promise<LaunchedChrome> {
  mkdirSync(launch.profileDir, { recursive: true });
  const running = chromeUsingProfile(launch.profileDir);
  if (running !== undefined)
    throw new ChromeProfileInUseError(launch.profileDir, running);
  for (let left = PORT_TRIES - 1; ; left--) {
    launch.signal?.throwIfAborted();
    try {
      return await startChrome(launch);
    } catch (err) {
      if (left === 0 || !PORT_TAKEN.test(String(err))) throw err;
      logger.debug(
        "chromedriver chose a port that is taken, starting it again",
      );
    }
  }
}

interface LaunchedChrome {
  proc: BrowserProcess;
  connector: BiDiConnector;
}

/** chromedriver picks a free port itself, but can find it taken when it opens it */
const PORT_TAKEN = /bind\(\) failed: Address already in use/;
const PORT_TRIES = 3;

async function startChrome(launch: ChromeLaunch): Promise<LaunchedChrome> {
  const driver = spawn(launch.driverPath, ["--port=0"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const proc = new ChromeProcess(driver);
  const onAbort = () => proc.kill();
  launch.signal?.addEventListener("abort", onAbort, { once: true });
  let connector: BiDiConnector | undefined;
  try {
    const port = await driverPort(driver);
    const base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/session`, {
      method: "POST",
      body: JSON.stringify(chromeCapabilities(launch)),
      signal: launch.signal ?? null,
    });
    const body = (await res.json()) as {
      value: {
        sessionId?: string;
        capabilities?: { webSocketUrl?: string };
        message?: string;
      };
    };
    const { sessionId, capabilities } = body.value;
    if (!res.ok || !sessionId || !capabilities?.webSocketUrl)
      throw new Error(
        `chromedriver could not start Chrome: ${body.value.message ?? res.statusText}`,
      );
    proc.session = `${base}/session/${sessionId}`;
    logger.verbose("Chrome BiDi socket: %s", capabilities.webSocketUrl);
    connector = await BiDiConnector.connect(capabilities.webSocketUrl, {
      ...(launch.commandTimeout !== undefined && {
        commandTimeout: launch.commandTimeout,
      }),
    });
    connector.onClosed(() => proc.ended());
    return { proc, connector };
  } catch (err) {
    connector?.kill();
    proc.kill();
    if (launch.signal?.aborted) throw launch.signal.reason;
    throw err;
  } finally {
    launch.signal?.removeEventListener("abort", onAbort);
  }
}

/** How many of chromedriver's last lines the error carries when it exits before it is ready */
const OUTPUT_TAIL_LINES = 10;

function driverPort(driver: ReturnType<typeof spawn>): Promise<number> {
  return new Promise((resolve, reject) => {
    const tail: string[] = [];
    const onData = (data: Buffer) => {
      logger.debug(`chromedriver: ${data}`);
      const match = String(data).match(/started successfully on port (\d+)/);
      if (match) resolve(Number(match[1]));
      for (const line of String(data).split("\n"))
        if (line.trim() !== "") tail.push(line);
      tail.splice(0, Math.max(0, tail.length - OUTPUT_TAIL_LINES));
    };
    driver.stdout?.on("data", onData);
    driver.stderr?.on("data", onData);
    driver.once("error", reject);
    driver.once("exit", (code, signal) =>
      reject(
        new Error(
          `chromedriver exited with code ${code ?? signal} before it was ready` +
            (tail.length > 0 ? `. Its last output:\n${tail.join("\n")}` : ""),
        ),
      ),
    );
  });
}

/** chromedriver as the process of a Chrome launch: ending it ends Chrome, and so does deleting the session */
export class ChromeProcess extends EventEmitter implements BrowserProcess {
  public session: string | undefined;
  private done = false;
  /** The session is being deleted: chromedriver is killed once that is over, not before */
  private quitting = false;

  constructor(
    private driver: Pick<
      ReturnType<typeof spawn>,
      "once" | "kill" | "exitCode" | "signalCode"
    >,
    private deleteSession: (url: string) => Promise<unknown> = (url) =>
      fetch(url, { method: "DELETE" }),
  ) {
    super();
    driver.once("exit", () => this.ended());
  }

  get exitCode(): number | null {
    return this.done ? (this.driver.exitCode ?? 0) : null;
  }

  get signalCode(): NodeJS.Signals | null {
    return this.driver.signalCode;
  }

  /** The socket or the chromedriver is gone: the launch is over */
  ended() {
    if (this.done) return;
    this.done = true;
    this.emit("exit");
    this.driver.kill();
  }

  kill(signal?: NodeJS.Signals): boolean {
    // Deleting the session makes chromedriver quit Chrome; killing chromedriver alone could leave it running
    const session = this.session;
    this.session = undefined;
    if (this.quitting) return true;
    if (session) {
      this.quitting = true;
      this.deleteSession(session)
        .catch(() => undefined)
        .finally(() => this.driver.kill(signal));
      return true;
    }
    return this.driver.kill(signal);
  }
}
