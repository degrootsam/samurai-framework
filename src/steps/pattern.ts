import type { Pattern } from "./model.js";

/** The group a pattern keeps: 1 when it has a capturing group, else 0 (the whole match) */
export function patternGroup({ source, flags }: Pattern): 0 | 1 {
  try {
    return (new RegExp(`${source}|`, flags).exec("")?.length ?? 1) > 1 ? 1 : 0;
  } catch {
    return 0;
  }
}
