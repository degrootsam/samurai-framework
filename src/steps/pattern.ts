import type { Pattern } from "./model.js";

/** The group a pattern keeps: 1 when it has a capturing group, else 0 (the whole match) */
export function patternGroup({ source, flags }: Pattern): 0 | 1 {
  try {
    return (new RegExp(`${source}|`, flags).exec("")?.length ?? 1) > 1 ? 1 : 0;
  } catch {
    return 0;
  }
}

/**
 * What a stored value keeps of what it read, as its statement does (`?.match(/…/)?.[group] ?? ""`): the read without a
 * pattern, else the pattern's first group or whole match; undefined when the pattern doesn't match or isn't valid
 */
export function keptByPattern(
  read: string,
  pattern: Pattern | undefined,
): string | undefined {
  if (!pattern) return read;
  let re: RegExp;
  try {
    re = new RegExp(pattern.source, pattern.flags);
  } catch {
    return undefined;
  }
  const match = read.match(re);
  return match ? (match[patternGroup(pattern)] ?? "") : undefined;
}
