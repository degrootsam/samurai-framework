import type { BrowserPermission } from "../flows/core/permissions.js";
import logger from "../logger/index.js";
import type { BiDiConnector } from "../transport/bidi-connection.js";
import { BiDiError } from "../transport/bidi-error.js";
import { isUnsupported } from "../transport/unsupported.js";
import type { NavigationInfo } from "../types/bidi-modules/browsing-context.js";

/** A page of a user context, by its address */
interface PermissionPlace {
  userContext: string;
  url: string;
}

/** The browser does not have the permission: an unknown command, or (Firefox) a name its `PermissionName` lacks */
const notKnown = (err: unknown): boolean =>
  isUnsupported(err) ||
  (err instanceof BiDiError &&
    err.code === "invalid argument" &&
    err.message.includes("PermissionName"));

/** The web origin of `url`; undefined for `about:blank`, `data:` and other pages that have none */
function webOrigin(url: string): string | undefined {
  try {
    const { protocol, origin } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Grants `use.permissions` to every origin the browser's pages open. A new origin is granted as soon as a navigation to
 * it starts (`browsingContext.navigationStarted`), before its document runs; the origins known up front (the base
 * URL's, those the pages are on) at once. A permission the browser does not have is reported once and skipped from then
 * on. A permission that is not listed is never touched: it stays as the browser has it. Firefox keeps a grant of the
 * browser's own context in its profile, after the browser closed, so `takeBack` puts those back to "prompt" at the end.
 */
export class PermissionGrants {
  private readonly names: BrowserPermission[] = [];
  /** `userContext origin` of every place that was granted `names` */
  private readonly granted = new Set<string>();
  /** Origins every user context gets, a context made later too */
  private readonly origins = new Set<string>();
  private subscribed: Promise<unknown> | undefined;

  constructor(
    private readonly connector: BiDiConnector,
    private readonly onUnknown: (name: BrowserPermission) => void,
  ) {}

  /**
   * Grants `names` from now on, besides the ones it grants already: to the origin of `base` in each of `userContexts`
   * (and in a context made later), to the origins of `places` and to every origin a page navigates to
   */
  public async add(
    names: readonly BrowserPermission[],
    {
      base,
      userContexts,
      places,
    }: {
      base?: string | undefined;
      userContexts: readonly string[];
      places: readonly PermissionPlace[];
    },
  ): Promise<void> {
    const fresh = names.filter((name) => !this.names.includes(name));
    this.names.push(...fresh);
    const origin = base === undefined ? undefined : webOrigin(base);
    if (origin) this.origins.add(origin);
    if (!this.subscribed) {
      this.connector.onEvent(
        "browsingContext.navigationStarted",
        this.onNavigation,
      );
      this.subscribed = this.connector.subscribe([
        "browsingContext.navigationStarted",
      ]);
    }
    await this.subscribed;
    for (const place of this.granted) {
      const [userContext, at] = place.split(" ") as [string, string];
      await this.send(userContext, at, fresh);
    }
    for (const userContext of userContexts)
      for (const known of this.origins)
        await this.grant({ userContext, url: known });
    for (const place of places) await this.grant(place);
  }

  /** A context was made: it gets the origins every context gets */
  public async userContext(id: string): Promise<void> {
    for (const origin of this.origins)
      await this.grant({ userContext: id, url: origin });
  }

  /**
   * Puts what was granted in the browser's own context back to "prompt", where a browser starts: otherwise Firefox
   * would still grant it in the next run on this profile. Failures are left: the browser may be going away already
   */
  public async takeBack(): Promise<void> {
    for (const place of this.granted) {
      const [userContext, origin] = place.split(" ") as [string, string];
      if (userContext !== "default") continue;
      for (const name of this.names)
        await this.connector
          .send("permissions.setPermission", {
            descriptor: { name },
            state: "prompt",
            origin,
          })
          .catch(() => undefined);
    }
  }

  private readonly onNavigation = ({ userContext, url }: NavigationInfo) => {
    this.grant({ userContext, url }).catch((err: unknown) =>
      logger.debug("Could not grant use.permissions to %s", url, { err }),
    );
  };

  /** Grants every name to the origin of `url` in `userContext`, unless that was done */
  private async grant({ userContext, url }: PermissionPlace): Promise<void> {
    const origin = webOrigin(url);
    const place = `${userContext} ${origin}`;
    if (origin === undefined || this.granted.has(place)) return;
    this.granted.add(place);
    await this.send(userContext, origin, [...this.names]);
  }

  private async send(
    userContext: string,
    origin: string,
    names: readonly BrowserPermission[],
  ): Promise<void> {
    for (const name of names) {
      if (!this.names.includes(name)) continue;
      try {
        await this.connector.send("permissions.setPermission", {
          descriptor: { name },
          state: "granted",
          origin,
          ...(userContext !== "default" && { userContext }),
        });
      } catch (err) {
        if (!notKnown(err)) throw err;
        this.names.splice(this.names.indexOf(name), 1);
        this.onUnknown(name);
      }
    }
  }
}
