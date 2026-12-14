import type Page from "../browser/page.js";
import type Locator from "../locator/locator.js";
import { rankLocator } from "../recorder/ranking.js";
import type { ElementHandle } from "../script/element-handle.js";
import { locatorFromSpec } from "../steps/build.js";
import type { LocatorCall, LocatorSpec } from "../steps/model.js";
import {
  RESOLVE_SCRIPT,
  SECRET_ON_SCREEN_SCRIPT,
  SNAPSHOT_SCRIPT,
} from "./snapshot-script.js";

/** A reference does not point at an element of the latest snapshot; the text says why and what to do */
export class SnapshotRefError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotRefError";
  }
}

/** The page as text for the model */
export interface Snapshot {
  /** Header, then one line per element: `[e12] button "Save" disabled` */
  text: string;
  /** Elements that got a reference */
  elements: number;
  /** Lines that did not fit the size cap */
  omitted: number;
}

/** What is different from the snapshot before: nothing, some lines (`text` lists them), or a page to read anew */
export type PageChange =
  { kind: "none" } | { kind: "lines" | "page"; text: string };

/** A change of more than this part of the page is read as a new page */
const NEW_PAGE_SHARE = 0.4;

/** The lines that tell the two texts apart, `-` for the old and `+` for the new ones; where the focus is does not count */
function changedLines(before: string, after: string): string[] {
  const lines = (text: string) =>
    text.split("\n").map((line) => line.replace(/ focused\b/, ""));
  const [old, now] = [lines(before), lines(after)];
  const [oldSet, nowSet] = [new Set(old), new Set(now)];
  return [
    ...old.filter((line) => !nowSet.has(line)).map((line) => `- ${line}`),
    ...now.filter((line) => !oldSet.has(line)).map((line) => `+ ${line}`),
  ];
}

/** An element of the latest snapshot, ready to act on */
export interface Located {
  ref: string;
  /** The locators the typed step is written with */
  spec: LocatorSpec;
  locator: Locator;
  /** `textbox "Email"`, for messages */
  description: string;
  /** A password or a field the caller marked secret: its value is never shown or typed by the model */
  secret: boolean;
  /** The page itself draws the value as dots (a password input), so even a screenshot does not show it */
  dotted: boolean;
}

export interface SnapshotOptions {
  /** CSS selectors of fields to treat as secret, besides password inputs. @default none */
  secretFields?: readonly string[];
  /** The size cap of the text in characters. @default 16000 */
  maxChars?: number;
}

/** The size cap when none is given */
const DEFAULT_MAX_CHARS = 16_000;

type Resolved =
  | {
      status: "ok";
      target: ElementHandle;
      candidates: LocatorCall[];
      secret: boolean;
      dotted: boolean;
      role: string;
      name: string;
    }
  | { status: "frame"; selector: string }
  | { status: "none" | "unknown" | "older" | "gone" | "nofocus" };

/** What the snapshot script answers */
interface Found {
  text: string;
  omitted: number;
  count: number;
  url: string;
  title: string;
  frames: FoundFrame[];
}

/** An iframe the snapshot script listed: its reference and the selector `frameLocator` reaches it with */
interface FoundFrame {
  ref: string;
  selector: string;
}

interface ScriptOptions {
  maxChars: number;
  secretFields: readonly string[];
  prefix: string;
}

/** Frames in frames are read this deep */
const MAX_FRAME_DEPTH = 3;
/** How long a frame's document is waited for */
const FRAME_TIMEOUT = 2000;

/**
 * Takes snapshots of a page and resolves their references. A reference (`e12`) stays the same for an element
 * while it lives and is valid until the next snapshot; after that, only the elements the new snapshot lists
 * resolve. A navigation to a new document starts over.
 */
export class Snapshotter {
  private readonly secretFields: readonly string[];
  private readonly maxChars: number;
  private last: { url: string; text: string } | undefined;
  /** The frames of the latest snapshot (`f1`), each as the selectors that reach it, outermost first */
  private frames = new Map<string, readonly string[]>();

  constructor(
    private readonly page: Page,
    options: SnapshotOptions = {},
  ) {
    this.secretFields = options.secretFields ?? [];
    this.maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  }

  public async take(): Promise<Snapshot> {
    const found = await this.page.evaluate<Found, ScriptOptions>(
      SNAPSHOT_SCRIPT,
      this.options("", this.maxChars),
    );
    this.frames = new Map();
    const lines = found.text === "" ? [] : found.text.split("\n");
    const tally = { count: found.count, omitted: found.omitted };
    await this.addFrames(lines, found.frames, [], tally);
    const header = `url: ${found.url}\ntitle: ${found.title}\n`;
    const marker =
      tally.omitted > 0
        ? `\n… [snapshot truncated: ${tally.omitted} more elements not shown]`
        : "";
    const text = header + lines.join("\n") + marker;
    this.last = { url: found.url, text };
    return {
      text,
      elements: tally.count,
      omitted: tally.omitted,
    };
  }

  private options(prefix: string, maxChars: number): ScriptOptions {
    return { maxChars, secretFields: this.secretFields, prefix };
  }

  /**
   * Puts each frame's own snapshot under its `frame` line, indented, and the frames in it under theirs, up to
   * `MAX_FRAME_DEPTH` deep. A frame that cannot be read now (it is still loading) shows nothing
   */
  private async addFrames(
    lines: string[],
    frames: readonly FoundFrame[],
    path: readonly string[],
    tally: { count: number; omitted: number },
  ): Promise<void> {
    if (path.length >= MAX_FRAME_DEPTH) return;
    for (const frame of frames) {
      const at = lines.findIndex((line) =>
        line.trimStart().startsWith(`[${frame.ref}] `),
      );
      if (at < 0) continue;
      const id = `f${this.frames.size + 1}`;
      const inside = [...path, frame.selector];
      this.frames.set(id, inside);
      const left = this.maxChars - lines.join("\n").length;
      if (left <= 0) continue;
      let child: Found;
      try {
        child = await this.evaluateIn<Found, ScriptOptions>(
          inside,
          SNAPSHOT_SCRIPT,
          this.options(id, left),
        );
      } catch {
        continue;
      }
      const indent = `${/^ */.exec(lines[at]!)![0]}  `;
      const own = child.text === "" ? [] : child.text.split("\n");
      await this.addFrames(own, child.frames, inside, tally);
      lines.splice(at + 1, 0, ...own.map((line) => indent + line));
      tally.count += child.count;
      tally.omitted += child.omitted;
    }
  }

  /** Runs a script of this file in the document of a frame */
  private evaluateIn<R, A>(
    frames: readonly string[],
    script: string,
    arg: A,
  ): Promise<R> {
    const [outer, ...rest] = frames;
    const frame = rest.reduce(
      (found, selector) => found.frameLocator(selector),
      this.page.frameLocator(outer!),
    );
    return frame
      .locator("xpath=/html")
      .evaluate<R, A>(`(html, arg) => (${script})(arg)`, arg, {
        timeout: FRAME_TIMEOUT,
      });
  }

  /** Takes a snapshot and tells it apart from the one before. The references are those of the new one */
  public async change(): Promise<PageChange> {
    const before = this.last;
    const { text } = await this.take();
    if (!before || before.url !== this.last?.url) return { kind: "page", text };
    const changed = changedLines(before.text, text);
    if (changed.length === 0) return { kind: "none" };
    const list = changed.join("\n");
    return list.length > text.length * NEW_PAGE_SHARE && changed.length > 10
      ? { kind: "page", text }
      : { kind: "lines", text: list };
  }

  /** The first caller-marked selector that matches a visible field showing its value in plain text, else undefined */
  public async secretOnScreen(): Promise<string | undefined> {
    if (this.secretFields.length === 0) return undefined;
    const found = await this.page.evaluate<string, object>(
      SECRET_ON_SCREEN_SCRIPT,
      { secretFields: this.secretFields },
    );
    return found === "" ? undefined : found;
  }

  /** The element behind `ref`, with the best locator that matches only it. Throws `SnapshotRefError` */
  public async locate(ref: string): Promise<Located> {
    const match = /^(f\d+)?e(\d+)$/.exec(ref.trim());
    if (!match)
      throw new SnapshotRefError(
        `"${ref}" is not a snapshot reference; references look like e12 (or f1e3 in a frame) and come from a snapshot`,
      );
    const label = `${match[1] ?? ""}e${Number(match[2])}`;
    const frames = match[1] === undefined ? [] : this.frames.get(match[1]);
    if (!frames)
      throw new SnapshotRefError(
        `${label} is in a frame the latest snapshot does not have; take a new snapshot`,
      );
    return this.locateWith(label, { ref: Number(match[2]) }, frames);
  }

  /** The element that has focus now (what `useSecret` fills), also inside a frame. Throws `SnapshotRefError` when nothing is focused */
  public async locateFocused(): Promise<Located> {
    return this.locateWith("the focused field", { focused: true }, []);
  }

  private async locateWith(
    label: string,
    which: { ref: number } | { focused: true },
    frames: readonly string[],
  ): Promise<Located> {
    const arg = { ...which, secretFields: this.secretFields };
    const found =
      frames.length === 0
        ? await this.page.evaluate<Resolved, object>(RESOLVE_SCRIPT, arg)
        : await this.evaluateIn<Resolved, object>(
            frames,
            RESOLVE_SCRIPT,
            arg,
          ).catch((): Resolved => ({ status: "gone" }));
    if (found.status === "frame" && frames.length < MAX_FRAME_DEPTH)
      return this.locateWith(label, which, [...frames, found.selector]);
    if (found.status !== "ok")
      throw new SnapshotRefError(
        refProblem(label, found.status === "frame" ? "nofocus" : found.status),
      );
    const spec = await rankLocator(
      this.page,
      found.target,
      found.candidates,
      2,
      frames,
    );
    if (!spec)
      throw new SnapshotRefError(
        `${label} has no locator that matches only that element; take a new snapshot`,
      );
    return {
      ref: label,
      spec,
      locator: locatorFromSpec(this.page, spec),
      description: describe(found.role, found.name),
      secret: found.secret,
      dotted: found.dotted,
    };
  }
}

function describe(role: string, name: string): string {
  const kind = role === "" ? "element" : role;
  return name === "" ? kind : `${kind} "${name}"`;
}

function refProblem(
  label: string,
  status: Exclude<Resolved["status"], "ok" | "frame">,
): string {
  switch (status) {
    case "none":
      return `${label} cannot be used: no snapshot has been taken of this page yet (the page is new or has reloaded); take a snapshot first`;
    case "unknown":
      return `${label} does not exist; use a reference from the latest snapshot`;
    case "older":
      return `${label} was in an earlier snapshot but is not in the latest one: the page changed; take a new snapshot`;
    case "gone":
      return `${label} is no longer on the page (it was removed after the snapshot); take a new snapshot`;
    case "nofocus":
      return "no field has focus; click the field first";
  }
}
