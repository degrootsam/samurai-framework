import type Page from "../browser/page.js";
import { maskText } from "../config/mask.js";
import type { FailedRequest } from "../network/network-tracker.js";
import type { Response } from "../network/response.js";
import type { APIRequestContext } from "../request/api-request-context.js";
import {
  closeFixtureCheck,
  openFixtureCheck,
  shortURL,
  type HarOutcome,
  type NetworkRuleAction,
  type ReplayedRequest,
} from "./fixture-check-sink.js";
import { RequestFixture } from "./request-fixture.js";

/** One line of a check's log: when (epoch ms) and what, secrets masked */
export interface FixtureCheckLine {
  at: number;
  text: string;
}

/** What a `network` fixture's rules did while it was checked */
export interface NetworkCounts {
  fulfilled: number;
  aborted: number;
  delayed: number;
}

/** What a `network` fixture that replays a HAR file did while it was checked */
export interface HarCounts {
  /** Requests answered from the file */
  fromFile: number;
  /** Requests the file has no answer for */
  notInFile: number;
  /** Whether those were blocked (`notFound: "abort"`) rather than sent on */
  blocked: boolean;
}

const COUNTED: Record<NetworkRuleAction, keyof NetworkCounts> = {
  fulfill: "fulfilled",
  abort: "aborted",
  delay: "delayed",
};

/**
 * The log of one fixture check: what the fixture reports itself (`reportFixture`), what its network rules did, the
 * pages the check's page opens and the requests it and the `request` fixture make. `close` stops listening.
 */
export class FixtureCheckLog {
  public readonly lines: FixtureCheckLine[] = [];
  /** The `request` fixture's requests since the last `takePhase`, as "POST /orders" */
  private requests: string[] = [];
  /** What an app-made fixture said its setup did, since the last `takePhase` */
  private reported: string | undefined;
  public readonly counts: NetworkCounts = {
    fulfilled: 0,
    aborted: 0,
    delayed: 0,
  };
  /** `blocked` is set by the check from the fixture's options; the replay only counts */
  public readonly harCounts: HarCounts = {
    fromFile: 0,
    notInFile: 0,
    blocked: true,
  };
  /** Requests a HAR replay answered and logged itself */
  private readonly replayed = new Set<string>();
  private readonly onResponse = (response: Response) => {
    const { request } = response;
    if (this.replayed.has(request.id)) return;
    const where = shortURL(response.url, this.baseURL);
    this.line(
      request.resourceType === "document" && request.navigation !== null
        ? `open ${where}`
        : `${request.method} ${where} → ${response.status}`,
    );
  };
  private readonly onFailed = (request: FailedRequest) => {
    if (this.replayed.has(request.id)) return;
    this.line(
      `${request.method} ${shortURL(request.url, this.baseURL)} → failed (${request.errorText})`,
    );
  };

  constructor(
    private readonly page: Page,
    private readonly baseURL: string | undefined,
    private readonly tell: (line: FixtureCheckLine) => void,
  ) {
    openFixtureCheck({
      line: (text) => this.line(text),
      rule: (action) => this.counts[COUNTED[action]]++,
      replay: (request, outcome) => this.replay(request, outcome),
      summary: (text) => (this.reported = maskText(text)),
    });
    page.on("response", this.onResponse);
    page.on("requestfailed", this.onFailed);
  }

  public line(text: string): void {
    const line = { at: Date.now(), text: maskText(text) };
    this.lines.push(line);
    this.tell(line);
  }

  /** A request a HAR replay answered: "GET /api/cart → from file 200", "GET https://x.test/v3 → not in file, blocked" */
  private replay(request: ReplayedRequest, outcome: HarOutcome): void {
    this.replayed.add(request.id);
    if (outcome.fromFile) this.harCounts.fromFile++;
    else this.harCounts.notInFile++;
    const what = outcome.fromFile
      ? `from file ${outcome.status}`
      : `not in file, ${outcome.blocked ? "blocked" : "let through"}`;
    this.line(
      `${request.method} ${shortURL(request.url, this.baseURL)} → ${what}`,
    );
  }

  /** A request the `request` fixture made, for the summary of the phase it was made in */
  public request(method: string, where: string): void {
    this.requests.push(maskText(`${method} ${where}`));
  }

  /** What the phase that just ended did: its requests and what the fixture reported; starts the next phase empty */
  public takePhase(): { requests: string[]; reported?: string } {
    const phase = {
      requests: this.requests,
      ...(this.reported !== undefined && { reported: this.reported }),
    };
    this.requests = [];
    this.reported = undefined;
    return phase;
  }

  /** A `request` fixture whose requests go into this log; they are sent as usual */
  public requestFixture(use: ConstructorParameters<typeof RequestFixture>[1]) {
    return new LoggedRequestFixture(this.baseURL, use, this);
  }

  public close(): void {
    closeFixtureCheck();
    this.page.off("response", this.onResponse);
    this.page.off("requestfailed", this.onFailed);
  }
}

const absolute = (url: string, base: string | undefined): string => {
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
};

/** The `request` fixture of a check: the same context, with each request and its status written to the log */
class LoggedRequestFixture extends RequestFixture {
  private logged: APIRequestContext | undefined;

  constructor(
    private readonly base: string | undefined,
    use: ConstructorParameters<typeof RequestFixture>[1],
    private readonly log: FixtureCheckLog,
  ) {
    super(base, use);
  }

  public override get(): APIRequestContext {
    if (this.logged) return this.logged;
    const context = super.get();
    const { base, log } = this;
    // `get`, `post` and the others call `this.fetch`, so wrapping `fetch` hears every request
    this.logged = new Proxy(context, {
      get(target, key, receiver) {
        if (key !== "fetch") return Reflect.get(target, key, receiver);
        return async (...args: Parameters<APIRequestContext["fetch"]>) => {
          const [given, options] = args;
          const method = (
            options?.method ??
            (typeof given === "object" && "method" in given
              ? given.method
              : undefined) ??
            "GET"
          ).toUpperCase();
          const url =
            typeof given === "string" || given instanceof URL
              ? String(given)
              : given.url;
          const where = shortURL(absolute(url, base), base);
          log.request(method, where);
          try {
            const response = await target.fetch.apply(receiver, args);
            log.line(`${method} ${where} → ${response.status()}`);
            return response;
          } catch (error) {
            log.line(
              `${method} ${where} → failed (${error instanceof Error ? error.message : String(error)})`,
            );
            throw error;
          }
        };
      },
    });
    return this.logged;
  }
}
