import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import logger from "../logger/index.js";
import { Intercept } from "../network/intercept.js";
import {
  claimStoppedNavigations,
  forbiddenHost,
  stoppedMessage,
  type NavigationPolicy,
  type NavigationViolation,
} from "../network/navigation-policy.js";
import type { BiDiConnector } from "../transport/bidi-connection.js";
import type { Subscription } from "../transport/subscriptions.js";
import type { BeforeRequestSentParameters } from "../types/bidi-modules/network.js";
import { ContextTree } from "./context-tree.js";

/** Request destinations of a navigation inside a page: an iframe is not a top-level navigation */
const FRAME_DESTINATIONS = new Set(["iframe", "frame"]);

/**
 * Checks every top-level navigation of a browser against a `NavigationPolicy` (the hosted runner's verified
 * addresses). A navigation to a host that is not allowed is reported; in `stop` mode it is also failed, and
 * `stopped` resolves with the error the test fails with. A page's own requests (images, scripts, fetch, iframes)
 * are never checked. In `stop` mode every request is held, so every one that is allowed is let go again.
 */
export class NavigationGuard {
  /** Resolves with the error of the first navigation that was stopped */
  public readonly stopped: Promise<Error>;
  private stop: (error: Error) => void = () => {};
  private hasStopped = false;
  private intercept: Intercept | undefined;
  private subscription: Subscription | undefined;

  private constructor(
    private connector: BiDiConnector,
    private policy: NavigationPolicy,
    private tree: ContextTree,
  ) {
    this.stopped = new Promise((resolve) => (this.stop = resolve));
  }

  /** Starts checking: listens to requests, and in `stop` mode holds them all */
  public static async start(
    connector: BiDiConnector,
    policy: NavigationPolicy,
  ): Promise<NavigationGuard> {
    const guard = new NavigationGuard(
      connector,
      policy,
      await ContextTree.create(connector),
    );
    connector.onEvent("network.beforeRequestSent", guard.onRequest);
    guard.subscription = await connector.subscribe([
      "network.beforeRequestSent",
    ]);
    if (policy.mode === "stop") {
      // Requests are answered in onRequest, which sees every event already
      guard.intercept = new Intercept(connector, undefined, () => {});
      claimStoppedNavigations(connector, guard.stops);
      await guard.intercept.sync(["**"]);
    }
    logger.verbose(
      "Checking top-level navigations (%s) against %d host pattern(s)",
      policy.mode,
      policy.hosts.length,
    );
    return guard;
  }

  /** Stops checking and lets go of the requests the guard would hold */
  public async dispose(): Promise<void> {
    this.connector.offEvent("network.beforeRequestSent", this.onRequest);
    claimStoppedNavigations(this.connector, () => false);
    await this.intercept?.sync([]);
    await this.subscription?.unsubscribe();
    await this.tree.dispose();
  }

  /** The host a top-level navigation goes to when it is not allowed; undefined for any other request */
  private violation(params: BeforeRequestSentParameters): string | undefined {
    if (params.navigation === null || params.context === null) return;
    if (this.tree.parentOf(params.context) !== null) return;
    if (FRAME_DESTINATIONS.has(params.request.destination)) return;
    return forbiddenHost(params.request.url, this.policy);
  }

  /** Whether the guard fails this request itself */
  private stops = (params: BeforeRequestSentParameters): boolean =>
    this.policy.mode === "stop" && this.violation(params) !== undefined;

  private onRequest = (params: BeforeRequestSentParameters) => {
    const host = this.violation(params);
    const url = params.request.url;
    if (host !== undefined) this.report({ url, host });
    if (!params.isBlocked || !this.intercept?.holds(params.intercepts)) return;
    const request = params.request.request;
    if (host !== undefined) {
      this.answer("network.failRequest", request, url);
      this.stopTest(url);
      return;
    }
    // Held by someone else's intercept too (a page's route): they answer it
    if ((params.intercepts ?? []).every((id) => this.intercept?.holds([id])))
      this.answer("network.continueRequest", request, url);
  };

  private answer(
    method: "network.failRequest" | "network.continueRequest",
    request: string,
    url: string,
  ) {
    this.connector
      .send(method, { request })
      .catch((err) =>
        logger.debug("Could not answer the request to %s", url, { err }),
      );
  }

  private stopTest(url: string) {
    if (this.hasStopped) return;
    this.hasStopped = true;
    this.stop(new Error(stoppedMessage(url)));
  }

  private report({ url, host }: { url: string; host: string }) {
    const { mode, report } = this.policy;
    const line: NavigationViolation = {
      url,
      host,
      mode,
      at: new Date().toISOString(),
    };
    if (mode === "stop")
      logger.error(
        "Stopped the navigation to %s: %s is not allowed",
        url,
        host,
      );
    else logger.warn("The test opened %s: %s is not allowed", url, host);
    if (!report) return;
    try {
      mkdirSync(path.dirname(path.resolve(report)), { recursive: true });
      appendFileSync(report, `${JSON.stringify(line)}\n`);
    } catch (err) {
      logger.warn("Could not write the navigation report %s", report, { err });
    }
  }
}
