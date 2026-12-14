import { CSS_LOCATE } from "./css-locator.js";
import { DOCUMENT_ORDER_JS, SHADOW_ROOTS_JS } from "./page-search.js";
import type { PageSearch } from "./page-step.js";
import { ROLE_LOCATE, roleSearchArgs } from "./role-locator.js";
import type { Selector } from "./selector.js";
import { TEXT_LOCATE } from "./text-locator.js";

/**
 * Function declaration run in the page as `(starts, kind, ...args)`: the browser's own locators stop at a shadow root,
 * so this searches the open shadow roots in the start nodes (the document when there are none) the way the
 * framework's page-side searches do. Empty, and quick, on a page without web components.
 */
export const SHADOW_LOCATE = `(starts, kind, ...args) => {
  ${SHADOW_ROOTS_JS}
  const bases = starts.length > 0 ? starts : [document];
  const roots = [].concat(...bases.map(shadowRootsIn));
  if (roots.length === 0) return [];
  const searches = { css: ${CSS_LOCATE}, text: ${TEXT_LOCATE}, role: ${ROLE_LOCATE} };
  const seen = new Set();
  return searches[kind](roots, ...args).filter((el) => {
    if (seen.has(el) || el.getRootNode() === document) return false;
    seen.add(el);
    return true;
  }).sort(${DOCUMENT_ORDER_JS});
}`;

/**
 * The shadow-root search for a step the browser locates itself (`css`, `testid`, a plain `text` or `role`); `undefined`
 * for `xpath`, which does not cross into a shadow root
 */
export function shadowSearch(selector: Selector): PageSearch | undefined {
  switch (selector.kind) {
    case "css":
      return { fn: SHADOW_LOCATE, args: ["css", selector.value] };
    case "testid":
      return {
        fn: SHADOW_LOCATE,
        args: [
          "css",
          `[data-testid="${selector.value.replace(/["\\]/g, "\\$&")}"]`,
        ],
      };
    case "text":
      return {
        fn: SHADOW_LOCATE,
        args: ["text", selector.value, selector.match, selector.ignoreCase],
      };
    case "role":
      return { fn: SHADOW_LOCATE, args: ["role", ...roleSearchArgs(selector)] };
    default:
      return undefined;
  }
}
