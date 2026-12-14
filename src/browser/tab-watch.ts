import type { BiDiConnector } from "../transport/bidi-connection.js";
import type { Info } from "../types/bidi-modules/browsing-context.js";
import type { AuthRequiredParameters } from "../types/bidi-modules/network.js";
import type Page from "./page.js";

/** What `watchTabs` tells: a tab or window the pages opened, one that closed, and an HTTP sign-in prompt */
export interface TabWatchHandlers {
  opened(page: Page): void;
  /** The id of a top-level context that closed */
  closed(context: string): void;
  /** The browser asks for an HTTP sign-in in this context (a streamed page cannot show its prompt) */
  signIn(context: string): void;
}

/**
 * Follows what a person driving a streamed page cannot see: the tabs and pop-up windows the pages open (each made a
 * `Page` by `adopt`), the ones that close, and the browser's HTTP sign-in prompts. Resolves with the function that
 * stops watching; a tab that opens while it is being adopted after that is left alone.
 */
export async function watchTabs(
  connector: BiDiConnector,
  adopt: (context: string, userContext: string) => Promise<Page>,
  handlers: TabWatchHandlers,
): Promise<() => Promise<void>> {
  let stopped = false;
  const created = (info: Info) => {
    // Frames have a parent; only a tab or a window is a page of its own
    if (info.parent) return;
    void adopt(info.context, info.userContext)
      .then((page) => {
        if (!stopped) handlers.opened(page);
      })
      .catch(() => undefined);
  };
  const destroyed = (info: Info) => {
    if (!info.parent && !stopped) handlers.closed(info.context);
  };
  const auth = (params: AuthRequiredParameters) => {
    if (!stopped) handlers.signIn(params.context ?? "");
  };
  connector.onEvent("browsingContext.contextCreated", created);
  connector.onEvent("browsingContext.contextDestroyed", destroyed);
  connector.onEvent("network.authRequired", auth);
  const off = () => {
    connector.offEvent("browsingContext.contextCreated", created);
    connector.offEvent("browsingContext.contextDestroyed", destroyed);
    connector.offEvent("network.authRequired", auth);
  };
  let subscription;
  try {
    subscription = await connector.subscribe([
      "browsingContext.contextCreated",
      "browsingContext.contextDestroyed",
      "network.authRequired",
    ]);
  } catch (error) {
    off();
    throw error;
  }
  const subscribed = subscription;
  return async () => {
    stopped = true;
    off();
    await subscribed.unsubscribe().catch(() => undefined);
  };
}
