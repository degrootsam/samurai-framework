/*
 * Replaying a HAR file (HTTP Archive 1.2, as a browser's Network panel saves it): the answers it holds, and which one
 * a request gets.
 */

/** An answer kept in a HAR file, ready for `Route.fulfill` */
export interface HarAnswer {
  status: number;
  headers: Record<string, string>;
  /** The `content.mimeType`, for a file whose headers have no `content-type` */
  contentType?: string;
  body: Buffer;
}

/** One request of a HAR file and its answer */
export interface HarEntry {
  method: string;
  url: string;
  answer: HarAnswer;
}

/** Headers a replayed answer leaves out: they belong to the connection it came over, or describe the body as it was sent */
const DROPPED_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The headers of an answer; a name given twice is joined with ", ", HTTP/2 pseudo-headers (":status") go */
function answerHeaders(list: unknown): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!Array.isArray(list)) return headers;
  for (const header of list) {
    if (!isObject(header)) continue;
    const { name, value } = header;
    if (typeof name !== "string" || typeof value !== "string") continue;
    const key = name.toLowerCase();
    if (key.startsWith(":") || DROPPED_HEADERS.has(key)) continue;
    headers[key] = key in headers ? `${headers[key]}, ${value}` : value;
  }
  return headers;
}

/** An entry's answer; undefined for one the browser never got (status 0: blocked, failed or cancelled) */
function answerOf(response: Record<string, unknown>): HarAnswer | undefined {
  const { status } = response;
  if (typeof status !== "number" || status < 100 || status > 599)
    return undefined;
  const content = isObject(response.content) ? response.content : {};
  const text = typeof content.text === "string" ? content.text : "";
  return {
    status,
    headers: answerHeaders(response.headers),
    ...(typeof content.mimeType === "string" &&
      content.mimeType !== "" && { contentType: content.mimeType }),
    body:
      content.encoding === "base64"
        ? Buffer.from(text, "base64")
        : Buffer.from(text, "utf8"),
  };
}

/**
 * The entries of a HAR file, in its order; undefined when `text` is not one (not JSON, no `log.entries` list, or an
 * entry without a request method and URL). Entries whose request never got an answer are left out.
 * @param text The file's content
 */
export function parseHar(text: string): HarEntry[] | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(data) || !isObject(data.log)) return undefined;
  const { entries } = data.log;
  if (!Array.isArray(entries)) return undefined;
  const parsed: HarEntry[] = [];
  for (const entry of entries) {
    if (!isObject(entry) || !isObject(entry.request)) return undefined;
    const { method, url } = entry.request;
    if (typeof method !== "string" || typeof url !== "string") return undefined;
    if (!isObject(entry.response)) return undefined;
    const answer = answerOf(entry.response);
    if (answer) parsed.push({ method: method.toUpperCase(), url, answer });
  }
  return parsed;
}

/** What a request is looked up by: its method and its URL without the fragment, query parameters sorted */
function requestKey(method: string, url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.searchParams.sort();
    return `${method.toUpperCase()} ${parsed.href}`;
  } catch {
    return `${method.toUpperCase()} ${url}`;
  }
}

/**
 * Finds the answer a request gets from `entries`, by method and URL (the order of the query parameters does not
 * matter). When the file has the same request more than once, each is used in turn; after the last one, the last
 * one answers again. Undefined for a request that is not in the file.
 * @param entries The file's entries, from `parseHar`
 */
export function harAnswers(
  entries: HarEntry[],
): (method: string, url: string) => HarAnswer | undefined {
  const byKey = new Map<string, HarAnswer[]>();
  for (const { method, url, answer } of entries) {
    const key = requestKey(method, url);
    const list = byKey.get(key);
    if (list) list.push(answer);
    else byKey.set(key, [answer]);
  }
  const used = new Map<string, number>();
  return (method, url) => {
    const key = requestKey(method, url);
    const list = byKey.get(key);
    if (!list) return undefined;
    const turn = used.get(key) ?? 0;
    used.set(key, turn + 1);
    return list[Math.min(turn, list.length - 1)];
  };
}
