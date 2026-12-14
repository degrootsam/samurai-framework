import { ACCESSIBLE_NAME_JS } from "../locator/accessible-name.js";
import { CANDIDATES_JS } from "../recorder/candidates.js";

/** Name of the page-global that holds the references of the latest snapshot */
const STORE_KEY = "samurai.agent.refs";

/**
 * Page-side: `isSecret(el, selectors)` is true for a field whose value must never leave the page: a password
 * input, a one-time code or card field (by `autocomplete`), or an element matching one of the caller's selectors.
 */
const DEEP_JS = String.raw`
  const activeOf = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  const isFrame = (el) => el.localName === "iframe" || el.localName === "frame";
  // The selector page.frameLocator takes for a frame: its id, name or title when only it has one, else an xpath
  const frameSelectorOf = (el) => {
    const css = (value) => '"' + value.replace(/["\\]/g, "\\$&") + '"';
    const tries = [];
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) tries.push("#" + el.id);
    for (const attribute of ["name", "title"]) {
      const value = el.getAttribute(attribute);
      if (value) tries.push(el.localName + "[" + attribute + "=" + css(value) + "]");
    }
    for (const selector of tries) {
      try { if (document.querySelectorAll(selector).length === 1) return selector; } catch (error) { /* next */ }
    }
    const parts = [];
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      let index = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.tagName === node.tagName) index++;
      }
      parts.unshift(node.localName + "[" + index + "]");
    }
    return "xpath=/" + parts.join("/");
  };
  // What is drawn inside an element: a web component's open shadow root instead of its own children, and what a slot shows
  const childrenOf = (el) => {
    if (el.shadowRoot) return Array.from(el.shadowRoot.children);
    if (el.localName === "slot") {
      const assigned = el.assignedElements({ flatten: true });
      return assigned.length > 0 ? assigned : Array.from(el.children);
    }
    return Array.from(el.children);
  };`;

const SECRET_JS = String.raw`
  const isSecret = (el, selectors) => {
    if (el.localName === "input" && (el.getAttribute("type") || "").toLowerCase() === "password") return true;
    if (/password|one-time-code|cc-/i.test(el.getAttribute("autocomplete") || "")) return true;
    for (const selector of selectors) {
      try { if (el.matches(selector)) return true; } catch (error) { /* a bad selector hides nothing */ }
    }
    return false;
  };`;

/**
 * Function declaration, called as `(options)` with `{ maxChars, secretFields, prefix }`. Writes the page as text (see
 * `Snapshotter.take`) and remembers the elements it numbered, so `RESOLVE_SCRIPT` can find them again. Secret
 * values are replaced here, in the page: they never reach the framework. `prefix` goes before every reference
 * (`f1e3` in the first frame); an iframe is a `frame` line, and `frames` lists them with the selector that reaches them.
 */
export const SNAPSHOT_SCRIPT = String.raw`(options) => {
  ${ACCESSIBLE_NAME_JS}
  ${SECRET_JS}
  ${DEEP_JS}
  const KEY = Symbol.for("${STORE_KEY}");
  const store = window[KEY] || (window[KEY] = { next: 1, ids: new WeakMap(), map: new Map() });
  store.map = new Map();
  const SHOWN = new Set(["button", "link", "textbox", "searchbox", "combobox", "listbox", "checkbox", "radio", "switch",
    "slider", "spinbutton", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "treeitem",
    "heading", "img", "navigation", "main", "banner", "contentinfo", "region", "form", "dialog", "alertdialog", "alert",
    "status", "table", "list", "listitem", "row", "cell", "columnheader", "rowheader", "gridcell", "article", "tablist",
    "menu", "toolbar", "progressbar"]);
  // Their text is their name: nothing inside is listed again
  const LEAF = new Set(["button", "link", "heading", "checkbox", "radio", "option", "switch", "tab", "menuitem",
    "menuitemcheckbox", "menuitemradio", "treeitem"]);
  const SKIPPED = new Set(["script", "style", "noscript", "template", "head", "svg"]);
  const cut = (text, max) => (text.length > max ? text.slice(0, max - 1) + "…" : text);
  const quote = (text) => '"' + text.replace(/"/g, '\\"') + '"';
  const lines = [];
  let size = 0;
  let omitted = 0;
  const add = (line) => {
    if (size + line.length + 1 > options.maxChars) { omitted++; return false; }
    lines.push(line);
    size += line.length + 1;
    return true;
  };
  const refOf = (el) => {
    let id = store.ids.get(el);
    if (id === undefined) { id = store.next++; store.ids.set(el, id); }
    return id;
  };
  const checkedOf = (el, role) => {
    if (!["checkbox", "radio", "switch", "menuitemcheckbox"].includes(role)) return "";
    const aria = el.getAttribute("aria-checked");
    if (aria === "mixed" || el.indeterminate) return " mixed";
    return (el.checked === true || aria === "true") ? " checked" : " unchecked";
  };
  const valueOf = (el, role) => {
    if (!["textbox", "searchbox", "spinbutton", "combobox", "slider", "listbox"].includes(role)) return "";
    let value = "";
    if (el.localName === "select") value = Array.from(el.selectedOptions).map((o) => o.label || o.textContent).join(", ");
    else if (typeof el.value === "string") value = el.value;
    if (value === "") return "";
    return " value=" + quote(isSecret(el, options.secretFields) ? "••••" : cut(squash(value), 80));
  };
  const statesOf = (el, role) => {
    let out = checkedOf(el, role);
    if (el.disabled === true || el.getAttribute("aria-disabled") === "true") out += " disabled";
    if (el.getAttribute("aria-expanded") === "true") out += " expanded";
    if (el.getAttribute("aria-expanded") === "false") out += " collapsed";
    if (el.selected === true || el.getAttribute("aria-selected") === "true") out += " selected";
    if (el.getAttribute("aria-pressed") === "true") out += " pressed";
    if (el.required === true || el.getAttribute("aria-required") === "true") out += " required";
    if (el.readOnly === true) out += " readonly";
    if (el === active) out += " focused";
    if (role === "heading") out += " level=" + (Number(el.getAttribute("aria-level")) || Number(el.localName.slice(1)) || 1);
    return out;
  };
  const ownText = (el) => squash(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(" "));
  const visit = (el, depth) => {
    if (el.nodeType !== 1 || SKIPPED.has(el.localName)) return;
    if (el.getAttribute("aria-hidden") === "true" || el.hidden) return;
    const style = getComputedStyle(el);
    if (style.display === "none") return;
    const visible = style.visibility !== "hidden" && style.visibility !== "collapse";
    const role = roleOf(el);
    const clickable = el.hasAttribute("onclick") || (el.hasAttribute("tabindex") && Number(el.getAttribute("tabindex")) >= 0);
    let indent = depth;
    if (visible && isFrame(el)) {
      // Its content is another document: the framework snapshots it and puts it under this line
      const id = refOf(el);
      const name = el.getAttribute("title") || el.getAttribute("name") || el.getAttribute("aria-label") || "";
      if (add("  ".repeat(depth) + "[" + options.prefix + "e" + id + "] frame" + (name ? " " + quote(cut(name, 100)) : ""))) {
        store.map.set(id, el);
        frames.push({ ref: options.prefix + "e" + id, selector: frameSelectorOf(el) });
      }
      return;
    }
    if (visible) {
      let line = "";
      if (SHOWN.has(role)) {
        const name = cut(accessibleName(el) || ownText(el), 100);
        line = role + (name ? " " + quote(name) : "") + valueOf(el, role) + statesOf(el, role);
      } else if (clickable) {
        line = "clickable " + quote(cut(accessibleName(el) || squash(el.textContent || ""), 100)) + statesOf(el, role);
      } else if (!["input", "select", "textarea"].includes(el.localName)) {
        const text = ownText(el);
        if (text) line = "text " + quote(cut(text, 160));
      }
      if (line) {
        const id = refOf(el);
        if (add("  ".repeat(depth) + "[" + options.prefix + "e" + id + "] " + line)) store.map.set(id, el);
        indent = depth + 1;
      }
    }
    if (LEAF.has(role)) return;
    for (const child of childrenOf(el)) visit(child, indent);
  };
  const active = activeOf();
  const frames = [];
  if (document.body) visit(document.body, 0);
  const text = lines.join("\n");
  return { text, omitted, count: store.map.size, url: location.href, title: document.title, frames };
}`;

/**
 * Function declaration, called as `({ ref, focused, secretFields })` with the number of a reference, or `focused`
 * for the element that has focus. Answers `{ status: "ok", target, candidates, secret, dotted, role, name }`, `{ status:
 * "frame", selector }` when the focus is inside an iframe, or a status
 * that says why the reference does not resolve: `none` (no snapshot in this document), `unknown`, `older` (it was
 * in an earlier snapshot), `gone` (removed since), `nofocus`.
 */
export const RESOLVE_SCRIPT = String.raw`(options) => {
  const KEY = Symbol.for("${STORE_KEY}");
  const store = window[KEY];
  const accessible = (() => { ${ACCESSIBLE_NAME_JS}; return { accessibleName, roleOf }; })();
  const candidates = (() => { ${CANDIDATES_JS}; return { candidatesOf }; })();
  ${SECRET_JS}
  ${DEEP_JS}
  let el;
  if (options.focused) {
    el = activeOf();
    if (!el || el === document.body || el === document.documentElement) return { status: "nofocus" };
    // The focus is in a frame: the framework asks that frame next
    if (isFrame(el)) return { status: "frame", selector: frameSelectorOf(el) };
  } else {
    if (!store) return { status: "none" };
    el = store.map.get(options.ref);
    if (!el) return { status: options.ref >= store.next ? "unknown" : "older" };
    if (!el.isConnected) return { status: "gone" };
  }
  return {
    status: "ok",
    target: el,
    candidates: candidates.candidatesOf(el),
    secret: isSecret(el, options.secretFields),
    dotted: el.localName === "input" && (el.getAttribute("type") || "").toLowerCase() === "password",
    role: accessible.roleOf(el),
    name: accessible.accessibleName(el),
  };
}`;

/**
 * Function declaration, called as `({ secretFields })`. Answers the first of the caller's selectors that matches a
 * visible field showing a value in plain text (a password input draws dots and does not count), else "".
 */
export const SECRET_ON_SCREEN_SCRIPT = String.raw`(options) => {
  for (const selector of options.secretFields) {
    let found = [];
    try { found = Array.from(document.querySelectorAll(selector)); } catch (error) { continue; }
    for (const el of found) {
      if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === "hidden") continue;
      if (el.localName === "input" && (el.getAttribute("type") || "").toLowerCase() === "password") continue;
      const shown = typeof el.value === "string" ? el.value : (el.textContent || "");
      if (shown.trim() !== "") return selector;
    }
  }
  return "";
}`;
