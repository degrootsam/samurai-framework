import { inspect } from "node:util";
import { format, type Logform } from "winston";

export const MASK = "••••";
/** Values shorter than this only match as a whole token, so "1" does not hide every digit */
const SHORT_LENGTH = 4;

const secrets = new Map<string, string>();
let patterns: RegExp[] = [];
/** The patterns of `maskMarkup`: also the HTML-escaped spellings */
let markupPatterns: RegExp[] = [];

/** Registers a secret value; every later maskText/maskDeep/log line hides it */
export function registerSecret(name: string, value: string): void {
  if (value === "") return;
  secrets.set(name, value);
  rebuild();
}

/** Forgets every registered secret: a run starts with none */
export function resetSecrets(): void {
  secrets.clear();
  patterns = [];
  markupPatterns = [];
}

export function isShortSecret(value: string): boolean {
  return value.length > 0 && value.length < SHORT_LENGTH;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A value plus its JSON-escaped, inspect-escaped and percent-encoded spellings */
function variants(value: string): string[] {
  const forms = [
    value,
    JSON.stringify(value).slice(1, -1),
    inspect(value).slice(1, -1),
    encodeURIComponent(value),
  ];
  return forms.filter((form) => form !== "");
}

const escapeText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (value: string) =>
  escapeText(value).replace(/"/g, "&quot;");

/**
 * A value as HTML may spell it: in text and in an attribute, and that again inside an attribute (an iframe's
 * `srcdoc`, up to three frames deep)
 */
function markupVariants(value: string): string[] {
  let spellings = [value];
  const all = new Set<string>();
  for (let depth = 0; depth < 4; depth++) {
    spellings = spellings.flatMap((s) => [escapeText(s), escapeAttribute(s)]);
    for (const spelling of spellings) all.add(spelling);
  }
  return [...all];
}

/** Patterns for `forms`, longest first so a secret that contains another one is hidden whole */
function patternsOf(forms: string[]): RegExp[] {
  return [...new Set(forms)]
    .sort((a, b) => b.length - a.length)
    .map((value) =>
      isShortSecret(value)
        ? new RegExp(
            `(?<![\\p{L}\\p{N}])${escapeRegExp(value)}(?![\\p{L}\\p{N}])`,
            "gu",
          )
        : new RegExp(escapeRegExp(value), "gu"),
    );
}

function rebuild(): void {
  const forms = [...secrets.values()].flatMap(variants);
  patterns = patternsOf(forms);
  markupPatterns = patternsOf([
    ...forms,
    ...[...secrets.values()].flatMap(markupVariants),
  ]);
}

export function maskText(text: string): string {
  let masked = text;
  for (const pattern of patterns) masked = masked.replace(pattern, MASK);
  return masked;
}

/** `maskText` for HTML: also hides a secret where the markup escaped it (`&amp;`, `&lt;`, `&quot;`, …) */
export function maskMarkup(html: string): string {
  let masked = html;
  for (const pattern of markupPatterns) masked = masked.replace(pattern, MASK);
  return masked;
}

/** A copy of `value` with every string in it masked, following JSON.stringify semantics for objects */
export function maskDeep<T>(value: T): T {
  if (patterns.length === 0) return value;
  return walk(value, new WeakSet()) as T;
}

function walk(value: unknown, path: WeakSet<object>): unknown {
  if (typeof value === "string") return maskText(value);
  if (value === null || typeof value !== "object") return value;
  if (path.has(value)) return "[Circular]";
  path.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => walk(item, path));
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === "function") return walk(toJSON.call(value), path);
    const entries: Array<[string, unknown]> = Object.entries(value);
    if (value instanceof Error) {
      const own = new Set(entries.map(([key]) => key));
      for (const key of ["name", "message", "stack"] as const) {
        if (!own.has(key)) entries.unshift([key, value[key]]);
      }
    }
    return Object.fromEntries(
      entries.map(([key, item]) => [key, walk(item, path)]),
    );
  } finally {
    path.delete(value);
  }
}

/**
 * Winston format that masks every string field of a log entry (message and metadata). Typed through winston's
 * re-export: logform is winston's dependency, not ours, so an inferred type can't be named under an isolated install
 */
export const maskFormat: Logform.FormatWrap = format((info) => {
  if (patterns.length === 0) return info;
  for (const key of Object.keys(info))
    info[key] = walk(info[key], new WeakSet());
  return info;
});
