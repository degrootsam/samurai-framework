import type { ModelMessage, ToolResultPart } from "ai";

export const STALE_SNAPSHOT_NOTE =
  "[old snapshot removed: call snapshot to read the page now]";
export const STALE_SCREENSHOT_NOTE =
  "[old screenshot removed: call screenshot to see the page now]";

/** Stands between what `act` or `navigate` did and the whole page it left behind */
export const PAGE_NOW = "\n\nThe page now:\n\n";

/** What an image weighs next to text, in characters */
const IMAGE_CHARS = 6000;

type Series = "snapshot" | "screenshot";
type Item = { series: Series; message: number; part: number };

/** Tools whose answer may carry the whole page */
const PAGE_TOOLS = new Set(["act", "navigate", "rewind"]);

/** A tool's text without the page it carried: what was done stays, the page goes */
function withoutPage(text: string): string {
  const at = text.indexOf(PAGE_NOW);
  return at < 0
    ? STALE_SNAPSHOT_NOTE
    : `${text.slice(0, at)}\n\n${STALE_SNAPSHOT_NOTE}`;
}

function isToolResult(part: unknown): part is ToolResultPart {
  return (part as { type?: string } | null)?.type === "tool-result";
}

function seriesOf(part: ToolResultPart): Series | undefined {
  const { output } = part;
  if (
    output.type === "text" &&
    (part.toolName === "snapshot"
      ? output.value !== STALE_SNAPSHOT_NOTE
      : PAGE_TOOLS.has(part.toolName) && output.value.includes(PAGE_NOW))
  )
    return "snapshot";
  if (
    output.type === "content" &&
    output.value.some((item) => item.type === "file")
  ) {
    return "screenshot";
  }
  return undefined;
}

function collectItems(
  messages: readonly ModelMessage[],
  openingPage: boolean,
): Item[] {
  const items: Item[] = [];
  const firstUser = messages.findIndex((message) => message.role === "user");
  messages.forEach((message, m) => {
    if (
      m === firstUser &&
      openingPage &&
      message.role === "user" &&
      Array.isArray(message.content)
    ) {
      const last = message.content.map((part) => part.type).lastIndexOf("text");
      const text = message.content[last];
      if (text?.type === "text" && text.text !== STALE_SNAPSHOT_NOTE)
        items.push({ series: "snapshot", message: m, part: last });
    }
    if (message.role !== "tool") return;
    message.content.forEach((part, p) => {
      const series = isToolResult(part) ? seriesOf(part) : undefined;
      if (series) items.push({ series, message: m, part: p });
    });
  });
  return items;
}

/** How much of the conversation a page takes up */
function charsOf(messages: readonly ModelMessage[], item: Item): number {
  if (item.series === "screenshot") return IMAGE_CHARS;
  const part = (messages[item.message]!.content as unknown[])[item.part] as
    ToolResultPart | { type: "text"; text: string };
  if (part.type === "text") return part.text.length;
  return part.output.type === "text" ? part.output.value.length : 0;
}

const THINKING_PARTS = new Set(["reasoning", "reasoning-file"]);

/**
 * Removes the thinking blocks (`reasoning` parts, including redacted ones) from
 * every assistant message. Text and tool calls stay. An assistant message that
 * would end up empty is dropped, since providers reject empty content. Messages
 * without thinking are returned as is; the input is never mutated.
 */
function withoutReasoning(messages: readonly ModelMessage[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.content)) {
      out.push(message);
      continue;
    }
    const kept = message.content.filter(
      (part) => !THINKING_PARTS.has(part.type),
    );
    if (kept.length === message.content.length) out.push(message);
    else if (kept.length > 0) out.push({ ...message, content: kept });
  }
  return out;
}

/**
 * Replaces every page dump except the latest of each kind (snapshots, screenshots)
 * with a short note, so the conversation does not resend stale pages. Returns new
 * objects for changed messages only; the input is never mutated.
 *
 * When it replaces anything it also drops all thinking blocks: Anthropic binds each
 * thinking block (signature) to the exact content before it, so editing earlier
 * content makes the next request fail with "Invalid signature in thinking block".
 * With nothing replaced the messages are returned untouched, which keeps the
 * prompt cache prefix intact, and the model its earlier thinking. So stale pages stay
 * until they hold more than `keepChars` characters together, and then all go at once:
 * the AI SDK carries the messages a step was sent into the next one, so what was
 * replaced stays replaced and the thinking that comes after it stays valid.
 */
export function pruneStalePages(
  messages: readonly ModelMessage[],
  options: { openingPage?: boolean; keepChars?: number } = {},
): ModelMessage[] {
  const items = collectItems(messages, options.openingPage ?? false);
  const lastOfSeries = new Map<Series, Item>();
  for (const item of items) lastOfSeries.set(item.series, item);
  const stale = items.filter((item) => lastOfSeries.get(item.series) !== item);
  const weight = stale.reduce((sum, item) => sum + charsOf(messages, item), 0);
  if (stale.length === 0 || weight <= (options.keepChars ?? 0))
    return [...messages];

  const out = [...messages];
  const copied = new Set<number>();
  for (const { series, message, part } of stale) {
    const original = out[message]!;
    if (!copied.has(message)) {
      out[message] = {
        ...original,
        content: [...(original.content as unknown[])],
      } as ModelMessage;
      copied.add(message);
    }
    const content = out[message]!.content as unknown[];
    const old = content[part] as
      ToolResultPart | { type: "text"; text: string };
    content[part] =
      old.type === "tool-result"
        ? {
            ...old,
            output: {
              type: "text",
              value:
                series === "screenshot"
                  ? STALE_SCREENSHOT_NOTE
                  : old.output.type === "text" && old.toolName !== "snapshot"
                    ? withoutPage(old.output.value)
                    : STALE_SNAPSHOT_NOTE,
            },
          }
        : { ...old, text: STALE_SNAPSHOT_NOTE };
  }
  return withoutReasoning(out);
}
