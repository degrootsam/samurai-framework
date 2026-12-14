import { maskText } from "../config/mask.js";
import logger from "../logger/index.js";
import {
  DOM_SNAPSHOT_SCRIPT,
  SNAPSHOT_BASE_CSS,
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
}

/** A page as static HTML */
export interface DomSnapshot {
  /** The document, secrets masked; absent when it was larger than `maxBytes` */
  html?: string;
  tooLarge?: true;
  /** The size of the window the page was in */
  viewport: { width: number; height: number };
  /** How far the page was scrolled */
  scroll: { x: number; y: number };
}

async function fetchSheet(href: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(href, { signal, redirect: "follow" });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.text();
}

/** A `<style>` for CSS read outside the page: it must not end the element or start another one */
function styleTag(css: string, media: string): string {
  const attribute =
    media && media !== "all"
      ? ` media="${media.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`
      : "";
  return `<style${attribute}>${css.replace(/<\/(style)/gi, "<\\/$1")}</style>`;
}

/** Puts the stylesheets of other origins in their places; one that cannot be read leaves nothing */
async function withSheets(
  dom: PageDom & { html: string },
  read: NonNullable<DomSnapshotOptions["readSheet"]>,
): Promise<string> {
  if (dom.sheets.length === 0) return dom.html;
  const signal = AbortSignal.timeout(SHEETS_MS);
  const styles = await Promise.all(
    dom.sheets.map(async ({ href, media }) => {
      try {
        const css = await read(href, signal);
        return css.length > SHEET_MAX_CHARS ? "" : styleTag(css, media);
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

/**
 * The page's document as static HTML: no scripts, form fields in their current state, styles written out, and
 * the secrets of the run masked. It shows what the page looked like without running or loading anything.
 */
export async function takeDomSnapshot(
  page: Page,
  options: DomSnapshotOptions = {},
): Promise<DomSnapshot> {
  const maxBytes = options.maxBytes ?? DOM_SNAPSHOT_MAX_BYTES;
  const dom = await page.evaluate<PageDom, Record<string, unknown>>(
    DOM_SNAPSHOT_SCRIPT,
    {
      maxChars: maxBytes,
      mask: options.mask ?? [],
      imageChars: Math.floor(maxBytes / 2),
      imageMs: 800,
      missingCss: SNAPSHOT_BASE_CSS,
    },
  );
  const { viewport, scroll } = dom;
  if (dom.html === undefined) return { tooLarge: true, viewport, scroll };
  const html = maskText(
    await withSheets(
      { ...dom, html: dom.html },
      options.readSheet ?? fetchSheet,
    ),
  );
  if (Buffer.byteLength(html) > maxBytes)
    return { tooLarge: true, viewport, scroll };
  return { html, viewport, scroll };
}
