import { maskMarkup } from "../config/mask.js";
import logger from "../logger/index.js";
import type Locator from "../locator/locator.js";
import {
  DOM_SNAPSHOT_SCRIPT,
  SNAPSHOT_BASE_CSS,
  TARGET_KEY,
  type DomTarget,
  type PageDom,
} from "./dom-snapshot-script.js";
import type Page from "./page.js";

/** The size a snapshot may have before it is compressed: a larger page is not kept */
const DOM_SNAPSHOT_MAX_BYTES = 5_000_000;

/** How long reading the stylesheets of another origin may take in all */
const SHEETS_MS = 2000;
/** The size one such stylesheet may have */
const SHEET_MAX_CHARS = 1_000_000;

export interface DomSnapshotOptions {
  /** CSS selectors of what must not be in the snapshot: their text and values are replaced. @default none */
  mask?: readonly string[];
  /** The size in bytes it may have. @default 5 MB */
  maxBytes?: number;
  /** Reads a stylesheet the page itself may not read (it is on another origin). @default over the network */
  readSheet?: (href: string, signal: AbortSignal) => Promise<string>;
  /**
   * Keeps a stylesheet of the page apart, already masked, and answers the address the snapshot links it with. Without
   * it every style is written into the snapshot.
   */
  storeStyle?: (css: string) => Promise<string>;
  /** The element to mark (`data-samurai-target`) and answer the box of: when the locator matches exactly one */
  target?: Locator;
}

/** The size from which a style is stored apart, when the caller stores styles */
const STORED_STYLE_CHARS = 1024;

/** A page as static HTML */
export interface DomSnapshot {
  /** The document, secrets masked; absent when it was larger than `maxBytes` */
  html?: string;
  tooLarge?: true;
  /** The size of the window the page was in */
  viewport: { width: number; height: number };
  /** How far the page was scrolled */
  scroll: { x: number; y: number };
  /** The target, when it matched exactly one element */
  target?: DomTarget;
}

/** Marks the one element `target` matches for the serializer; nothing when it matches none or several */
async function markTarget(target: Locator | undefined): Promise<void> {
  if (!target) return;
  try {
    await target.evaluateAll((elements: Element[], key: string) => {
      const [element] = elements;
      if (elements.length !== 1 || !element) return;
      const view = element.ownerDocument.defaultView as unknown as Record<
        symbol,
        unknown
      >;
      view[Symbol.for(key)] = element;
    }, TARGET_KEY);
  } catch (err) {
    logger.debug("Could not find the target for the DOM snapshot", { err });
  }
}

async function fetchSheet(href: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(href, { signal, redirect: "follow" });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.text();
}

const attributeText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const mediaAttribute = (media: string) =>
  media && media !== "all" ? ` media="${attributeText(media)}"` : "";

/** A `<style>` for CSS read outside the page: it must not end the element or start another one */
function styleTag(css: string, media: string): string {
  return `<style${mediaAttribute(media)}>${css.replace(/<\/(style)/gi, "<\\/$1")}</style>`;
}

/** Where a style goes: in the snapshot, or stored apart and linked when the caller stores styles */
async function placeStyle(
  css: string,
  media: string,
  store: DomSnapshotOptions["storeStyle"],
): Promise<string> {
  const masked = maskMarkup(css);
  if (!store || masked.length < STORED_STYLE_CHARS)
    return styleTag(masked, media);
  const href = await store(masked);
  return `<link rel="stylesheet" href="${attributeText(href)}"${mediaAttribute(media)}>`;
}

/** Puts the stylesheets of other origins in their places; one that cannot be read leaves nothing */
async function withSheets(
  dom: PageDom & { html: string },
  read: NonNullable<DomSnapshotOptions["readSheet"]>,
  store: DomSnapshotOptions["storeStyle"],
): Promise<string> {
  if (dom.sheets.length === 0) return dom.html;
  const signal = AbortSignal.timeout(SHEETS_MS);
  const styles = await Promise.all(
    dom.sheets.map(async ({ href, media }) => {
      try {
        const css = await read(href, signal);
        return css.length > SHEET_MAX_CHARS
          ? ""
          : await placeStyle(css, media, store);
      } catch (err) {
        logger.debug("Could not read a stylesheet for the DOM snapshot", {
          href,
          err,
        });
        return "";
      }
    }),
  );
  return dom.html.replace(
    /<!--samurai-sheet:(\d+)-->/g,
    (_mark, index: string) => styles[Number(index)] ?? "",
  );
}

/** Puts the styles the page answered apart in their places: stored and linked */
async function withStyles(
  html: string,
  styles: PageDom["styles"],
  store: NonNullable<DomSnapshotOptions["storeStyle"]>,
): Promise<string> {
  if (styles.length === 0) return html;
  const tags = await Promise.all(
    styles.map(({ css, media }) => placeStyle(css, media, store)),
  );
  return html.replace(
    /<!--samurai-style:(\d+)-->/g,
    (_mark, index: string) => tags[Number(index)] ?? "",
  );
}

/**
 * The page's document as static HTML: no scripts, form fields in their current state, styles written out, and
 * the secrets of the run masked. It shows what the page looked like without running or loading anything.
 */
export async function takeDomSnapshot(
  page: Page,
  options: DomSnapshotOptions = {},
): Promise<DomSnapshot> {
  const maxBytes = options.maxBytes ?? DOM_SNAPSHOT_MAX_BYTES;
  await markTarget(options.target);
  const dom = await page.evaluate<PageDom, Record<string, unknown>>(
    DOM_SNAPSHOT_SCRIPT,
    {
      maxChars: maxBytes,
      mask: options.mask ?? [],
      imageChars: Math.floor(maxBytes / 2),
      imageMs: 800,
      missingCss: SNAPSHOT_BASE_CSS,
      externalStyles: options.storeStyle ? STORED_STYLE_CHARS : 0,
    },
  );
  const { viewport, scroll } = dom;
  if (dom.html === undefined) return { tooLarge: true, viewport, scroll };
  const { storeStyle } = options;
  const sheets = await withSheets(
    { ...dom, html: dom.html },
    options.readSheet ?? fetchSheet,
    storeStyle,
  );
  const html = maskMarkup(
    storeStyle ? await withStyles(sheets, dom.styles, storeStyle) : sheets,
  );
  if (Buffer.byteLength(html) > maxBytes)
    return { tooLarge: true, viewport, scroll };
  const { target } = dom;
  const attribute = target?.attribute && {
    name: target.attribute.name,
    value: maskMarkup(target.attribute.value),
  };
  return {
    html,
    viewport,
    scroll,
    ...(target && {
      target: { box: target.box, ...(attribute && { attribute }) },
    }),
  };
}
