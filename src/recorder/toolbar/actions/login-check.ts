import { chainToSource } from "../../../steps/emit.js";
import type { LocatorSpec } from "../../../steps/model.js";
import { describeCall } from "../describe.js";
import { LEFT, type PageScope } from "../page-scope.js";
import type { ActionReply, LoginPick, ToolbarState } from "../protocol.js";
import type { ControllerDeps, Of, Reply } from "../types.js";
import { fail, PAUSED, PICK_AGAIN, UNIDENTIFIABLE } from "./reply.js";

/** What the login check uses of the controller */
export interface LoginCheckHost {
  readonly deps: ControllerDeps;
  readonly scope: PageScope;
  isPaused(): boolean;
  reply(id: number, result: Reply): void;
  push(): void;
}

/** The element picked for the question, until it is used or the page changes */
interface Picked {
  id: number;
  locator: LocatorSpec;
  label: string;
  source: string;
}

const UNKNOWN: LoginPick = { ok: false, error: UNIDENTIFIABLE };

/** The locator's primary chain as code, through its iframes, without `page.`: what a fixture's `check: { locator }` takes */
const sourceOf = (locator: LocatorSpec) =>
  chainToSource(locator.chain, locator.frames).replace(/^page\./, "");

/**
 * Pick login check, while recording the login test of an auth fixture: a picked element is answered with its
 * label and locator, and Use as login check records a Visible expect step on it and reports it as the check.
 */
export class LoginCheckTool {
  private pick: Picked | undefined;
  /** The label of the element used as the login check */
  private chosen: string | undefined;

  constructor(
    private readonly host: LoginCheckHost,
    private readonly fixtureLabel: string,
  ) {}

  /** What the hint bar shows */
  public state(): NonNullable<ToolbarState["loginCheck"]> {
    return {
      fixtureLabel: this.fixtureLabel,
      ...(this.chosen !== undefined && { picked: this.chosen }),
    };
  }

  /** A page load, a pause or a replay: the picked element is gone */
  public forget(): void {
    this.pick = undefined;
  }

  /** A click while picking: the element's label and its locator, for the question */
  public async picked(message: Of<"login-pick">): Promise<void> {
    const { deps, scope } = this.host;
    const page = scope.current;
    if (this.host.isPaused()) return this.host.reply(message.id, fail(PAUSED));
    let found: LoginPick | typeof LEFT;
    try {
      found = await scope.whileOn(async (): Promise<LoginPick> => {
        const locator =
          message.target &&
          (await deps.rank(message.target, message.candidates));
        if (!locator) return UNKNOWN;
        const label = describeCall(locator.chain[0]!);
        const source = sourceOf(locator);
        if (page === scope.current)
          this.pick = { id: message.id, locator, label, source };
        return { ok: true, label, locator: source };
      });
    } catch {
      found = UNKNOWN; // the element went away while it was ranked
    }
    // The page that asked is gone: its successor's toolbar isn't waiting for this
    if (found === LEFT || page !== scope.current) return;
    this.host.reply(message.id, found);
  }

  /** Use as login check: a Visible expect step on the picked element, which becomes the fixture's check */
  public async use(message: Of<"login-check">): Promise<ActionReply> {
    if (this.host.isPaused()) return fail(PAUSED);
    const pick = this.pick;
    if (!pick || pick.id !== message.id) return fail(PICK_AGAIN);
    this.pick = undefined;
    this.host.deps.observe({
      type: "expect",
      locator: pick.locator,
      not: false,
      expectation: { matcher: "toBeVisible" },
    });
    this.chosen = pick.label;
    this.host.deps.loginCheck?.({ locator: pick.source, label: pick.label });
    this.host.push();
    return { ok: true };
  }
}
