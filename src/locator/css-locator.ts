import { DOCUMENT_ORDER_JS, ROOTS_JS } from "./page-search.js";

/**
 * Function declaration run in the page as `(starts, css)`: the elements matching a CSS selector in the start nodes
 * and the open shadow roots in them, each tree matched on its own, unique and in document order. A bad selector
 * throws, as the browser's own locator does.
 *
 * A string, so the transpiler cannot inject helpers that do not exist in the page.
 */
export const CSS_LOCATE = `(starts, css) => {
  ${ROOTS_JS}
  const seen = new Set();
  const matches = [];
  for (const root of roots) {
    for (const el of root.querySelectorAll(css)) {
      if (seen.has(el)) continue;
      seen.add(el);
      matches.push(el);
    }
  }
  return matches.sort(${DOCUMENT_ORDER_JS});
}`;
