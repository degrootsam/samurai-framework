/**
 * Page-side pieces the text and label searches share. They are strings, glued into the function declarations
 * of `TEXT_LOCATE` and `LABEL_LOCATE`, which run in the page with `(starts, value, match, ignoreCase)` in scope.
 */

/**
 * `normalise` collapses whitespace and trims (lower-casing with `ignoreCase`); `textMatches` compares a text with `value` by
 * `match`. A RegExp `value` is tested on the collapsed text as written (flags kept, `g` and `y` dropped); `match` and
 * `ignoreCase` then do not apply.
 */
export const MATCHING_JS = `
  const collapse = (text) => String(text).replace(/\\s+/g, " ").trim();
  const normalise = (text) => {
    const collapsed = collapse(text);
    return ignoreCase ? collapsed.toLowerCase() : collapsed;
  };
  const pattern = typeof value === "string" ? null : new RegExp(value.source, value.flags.replace(/[gy]/g, ""));
  const wanted = pattern ? "" : normalise(value);
  const textMatches = (text) => {
    if (pattern) return pattern.test(collapse(text));
    const normal = normalise(text);
    return match === "full" ? normal === wanted : normal.includes(wanted);
  };`;

/**
 * Page-side: `shadowRootsIn(node)`, the open shadow roots in and under a node (its own one too), nested ones included.
 * A closed shadow root is not reachable and stays out.
 */
export const SHADOW_ROOTS_JS = `
  const shadowRootsIn = (node) => {
    const found = [];
    const walk = (root) => {
      if (!root.querySelectorAll) return;
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot) { found.push(el.shadowRoot); walk(el.shadowRoot); }
      }
    };
    if (node.shadowRoot) { found.push(node.shadowRoot); walk(node.shadowRoot); }
    walk(node);
    return found;
  };`;

/**
 * The nodes to search in: the start nodes, else the whole document, and every open shadow root in them, so a search
 * finds the elements of web components too
 */
export const ROOTS_JS = `${SHADOW_ROOTS_JS}
  const bases = starts.length > 0 ? starts : [document];
  const roots = bases.concat(...bases.map(shadowRootsIn));`;

/**
 * A sort callback putting elements in document order. Elements of different trees (a shadow root and the page) are
 * ordered by where their trees stand: a host's shadow content comes before the host's own children.
 */
export const DOCUMENT_ORDER_JS = `(a, b) => {
  if (a === b) return 0;
  if (!a.getRootNode || a.getRootNode() === b.getRootNode()) return a.compareDocumentPosition(b) & 4 ? -1 : 1;
  const path = (node) => { const list = []; for (let n = node; n; n = n.parentNode || n.host) list.unshift(n); return list; };
  const left = path(a), right = path(b);
  let i = 0;
  while (i < left.length && i < right.length && left[i] === right[i]) i++;
  if (i === left.length) return -1;
  if (i === right.length) return 1;
  if (left[i].nodeType === 11) return -1;
  if (right[i].nodeType === 11) return 1;
  return left[i].compareDocumentPosition(right[i]) & 4 ? -1 : 1;
}`;

/**
 * Function declaration run in the page as `(elements)`: the same elements in document order. A search with
 * several start nodes answers per start node, so its results are not in document order.
 */
export const SORT_IN_DOCUMENT_ORDER = `(elements) => elements.slice().sort(${DOCUMENT_ORDER_JS})`;
