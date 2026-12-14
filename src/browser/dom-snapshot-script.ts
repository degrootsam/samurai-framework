import { SECRET_JS } from "./secret-field.js";

/** What `DOM_SNAPSHOT_SCRIPT` answers */
export interface PageDom {
  /** The page as static HTML; absent when it did not fit `maxChars` */
  html?: string;
  tooLarge?: true;
  /** Stylesheets the page could not read (another origin): `<!--samurai-sheet:N-->` in `html` marks where N goes */
  sheets: { href: string; media: string }[];
  /** With `externalStyles`: the larger styles, which `<!--samurai-style:N-->` in `html` stands for */
  styles: { css: string; media: string }[];
  viewport: { width: number; height: number };
  scroll: { x: number; y: number };
}

/** The style every snapshot starts with: an image it does not hold is a dashed box with the image icon */
export const SNAPSHOT_BASE_CSS =
  "img[data-samurai-missing]{box-sizing:border-box;display:inline-block;border:1px dashed #a1a1aa;border-radius:6px;" +
  "background:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' " +
  "stroke='%2371717a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect width='18' height='18' " +
  "x='3' y='3' rx='2' ry='2'/%3E%3Ccircle cx='9' cy='9' r='2'/%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'/%3E" +
  '%3C/svg%3E") center/16px no-repeat}';

/**
 * Function declaration, called as `(options)` with `{ maxChars, mask, imageChars, imageMs, missingCss, externalStyles }`.
 * With `externalStyles`, a style of that many characters or more is answered apart, for the caller to store once.
 * Writes the document
 * as static HTML that needs no script and no network to look like the page: scripts, event handlers and script
 * URLs are left out, readable stylesheets are written out as `<style>`, form fields carry their current state,
 * open shadow roots become declarative ones, and small images and canvases are kept as data URLs (within
 * `imageChars` characters and `imageMs` milliseconds in all). The value of a password field, of a field matching
 * `mask` and of a hidden input never leaves the page; text inside an element matching `mask` is replaced.
 * An iframe is kept as an empty box: its document is not part of the snapshot.
 */
export const DOM_SNAPSHOT_SCRIPT = String.raw`(options) => {
  ${SECRET_JS}
  const XHTML = "http://www.w3.org/1999/xhtml";
  const MASK = "••••";
  const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
    "track", "wbr"]);
  // Never written: code, what only code reads, and what would load something
  const DROPPED = new Set(["script", "noscript", "base", "template", "source", "track", "param", "noembed", "noframes"]);
  // Their content comes from somewhere else: the box stays, the address goes
  const EMBEDS = new Set(["iframe", "frame", "video", "audio", "embed", "object"]);
  const NEVER = new Set(["srcset", "ping", "integrity", "nonce", "srcdoc", "autofocus", "autoplay"]);
  const URLS = new Set(["href", "src", "action", "formaction", "poster", "data", "background", "xlink:href"]);
  const SCRIPT_URL = /^(javascript|vbscript|data:text\/html)/i;
  const TOO_LARGE = {};
  const out = [];
  const sheets = [];
  const styles = [];
  let size = 0;
  let imageChars = options.imageChars;
  const started = performance.now();
  const put = (text) => {
    size += text.length;
    if (size > options.maxChars) throw TOO_LARGE;
    out.push(text);
  };
  const text = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const quoted = (value) => '"' + text(value).replace(/"/g, "&quot;") + '"';
  const attribute = (name, value) => put(" " + name + "=" + quoted(value));

  /** The element's attributes as they are, without the ones in "skip" and without anything that runs or loads */
  const attributes = (el, skip) => {
    const embed = EMBEDS.has(el.localName);
    for (const { name, value } of Array.from(el.attributes)) {
      const lower = name.toLowerCase();
      if (skip.includes(lower) || lower.startsWith("on") || NEVER.has(lower)) continue;
      if (!/^[^\s"'<>\/=]+$/.test(name)) continue;
      if (embed && URLS.has(lower)) continue;
      if (URLS.has(lower) && SCRIPT_URL.test(value.replace(/[\u0000- ]+/g, ""))) continue;
      attribute(name, value);
    }
  };

  /** The rules of a stylesheet as text, with what it imports written out; null when the page may not read it */
  const cssOf = (sheet, depth) => {
    let rules;
    try { rules = sheet.cssRules; } catch (error) { return null; }
    let css = "";
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSImportRule) {
        const inner = rule.styleSheet && depth < 5 ? cssOf(rule.styleSheet, depth + 1) : null;
        if (inner === null) continue;
        const media = rule.media ? rule.media.mediaText : "";
        css += media && media !== "all" ? "@media " + media + "{" + inner + "}\n" : inner;
      } else css += rule.cssText + "\n";
    }
    return css;
  };
  const style = (css, media) => {
    if (options.externalStyles && css.length >= options.externalStyles) {
      size += css.length;
      if (size > options.maxChars) throw TOO_LARGE;
      put("<!--samurai-style:" + styles.length + "-->");
      styles.push({ css, media: media || "" });
      return;
    }
    put("<style");
    if (media && media !== "all") attribute("media", media);
    // A style element ends at the first "</style": CSS may hold one in a string
    put(">" + css.replace(/<\/(style)/gi, "<\\/$1") + "</style>");
  };
  const sheetOf = (el) => {
    const sheet = el.sheet;
    if (!sheet || sheet.disabled) return;
    const media = sheet.media ? sheet.media.mediaText : "";
    const css = cssOf(sheet, 0);
    if (css !== null) return style(css, media);
    if (!/^https?:/i.test(sheet.href || "")) return;
    put("<!--samurai-sheet:" + sheets.length + "-->");
    sheets.push({ href: sheet.href, media });
  };
  const adopted = (root) => {
    for (const sheet of Array.from(root.adoptedStyleSheets || [])) {
      const css = sheet.disabled ? null : cssOf(sheet, 0);
      if (css) style(css, sheet.media ? sheet.media.mediaText : "");
    }
  };

  /** A data URL for what is drawn, when it is small enough and there is time and room left; else "" */
  const picture = (draw) => {
    if (imageChars <= 0 || performance.now() - started > options.imageMs) return "";
    try {
      const url = draw();
      if (!url.startsWith("data:image/") || url.length > imageChars || url.length > 400000) return "";
      imageChars -= url.length;
      return url;
    } catch (error) {
      // An image from another origin taints the canvas: it stays out
      return "";
    }
  };
  const image = (el, masked) => {
    const current = el.currentSrc || el.getAttribute("src") || "";
    let src = "";
    if (!masked && current.startsWith("data:")) src = picture(() => current);
    else if (!masked && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      src = picture(() => {
        const scale = Math.min(1, 1600 / el.naturalWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(el.naturalWidth * scale);
        canvas.height = Math.round(el.naturalHeight * scale);
        canvas.getContext("2d").drawImage(el, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/webp", 0.8);
      });
    }
    put("<img");
    if (src) {
      attributes(el, ["src", "loading"]);
      attribute("src", src);
    } else {
      // The box keeps the size the image had
      const box = el.getBoundingClientRect();
      attributes(el, ["src", "loading", "style"]);
      attribute("style", (el.getAttribute("style") || "") + ";width:" + box.width + "px;height:" + box.height + "px");
      put(' data-samurai-missing=""');
    }
    put(">");
  };
  const canvasOf = (el) => {
    const src = picture(() => el.toDataURL("image/webp", 0.8));
    put(src ? "<img" : "<canvas");
    attributes(el, []);
    if (src) attribute("src", src);
    put(src ? ">" : "></canvas>");
  };

  /** A form field with the state it has now, which the attributes of the page's own HTML do not say */
  const field = (el, masked) => {
    const name = el.localName;
    const secret = masked || isSecret(el, options.mask);
    if (name === "input") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      put("<input");
      attributes(el, ["value", "checked"]);
      if (type === "checkbox" || type === "radio") {
        if (el.hasAttribute("value")) attribute("value", el.getAttribute("value"));
        if (el.checked) put(' checked=""');
      } else if (type !== "file" && type !== "hidden" && el.value !== "") attribute("value", secret ? MASK : el.value);
      put(">");
      return;
    }
    if (name === "textarea") {
      put("<textarea");
      attributes(el, []);
      const value = secret && el.value !== "" ? MASK : el.value;
      // The parser drops a first line break
      put(">" + (value.startsWith("\n") ? "\n" : "") + text(value) + "</textarea>");
      return;
    }
    put("<option");
    attributes(el, ["selected"]);
    if (el.selected) put(' selected=""');
    put(">" + text(masked ? MASK : el.textContent || "") + "</option>");
  };

  const visit = (node, masked) => {
    if (node.nodeType === 3) {
      const value = node.nodeValue || "";
      put(text(masked && value.trim() !== "" ? MASK : value));
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node;
    const html = el.namespaceURI === XHTML;
    const name = html ? el.localName : el.tagName;
    if (DROPPED.has(name.toLowerCase())) return;
    if (html) {
      if (name === "link") return sheetOf(el);
      if (name === "style") {
        const css = el.sheet ? cssOf(el.sheet, 0) : null;
        return style(css === null ? el.textContent || "" : css, el.getAttribute("media") || "");
      }
      if (name === "meta" && el.hasAttribute("http-equiv")) return;
      if (name === "img") return image(el, masked);
      if (name === "canvas") return canvasOf(el);
      if (name === "input" || name === "textarea" || name === "option") return field(el, masked);
    }
    const hidden = masked || isSecret(el, options.mask);
    put("<" + name);
    attributes(el, []);
    put(">");
    if (html && VOID.has(name)) return;
    if (html && el === document.head) {
      put('<meta charset="utf-8"><style data-samurai="">' + options.missingCss + "</style>");
      adopted(document);
    }
    if (el.shadowRoot) {
      put('<template shadowrootmode="open">');
      adopted(el.shadowRoot);
      for (const child of Array.from(el.shadowRoot.childNodes)) visit(child, hidden);
      put("</template>");
    }
    if (!(html && EMBEDS.has(name))) {
      // The parser drops a first line break in a pre
      if (html && name === "pre" && (el.textContent || "").startsWith("\n")) put("\n");
      for (const child of Array.from(el.childNodes)) visit(child, hidden);
    }
    if (html && el === document.body && (window.scrollX || window.scrollY)) {
      // Opened at "#samurai-scroll", the snapshot starts where the page was scrolled to
      put('<div id="samurai-scroll" style="position:absolute;left:' + window.scrollX + "px;top:" + window.scrollY +
        'px;width:1px;height:1px;pointer-events:none"></div>');
    }
    put("</" + name + ">");
  };

  const answer = {
    sheets,
    styles,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
  };
  try {
    if (document.doctype) put("<!DOCTYPE html>");
    if (document.documentElement) visit(document.documentElement, false);
  } catch (error) {
    if (error === TOO_LARGE) return { ...answer, tooLarge: true };
    throw error;
  }
  return { ...answer, html: out.join("") };
}`;
