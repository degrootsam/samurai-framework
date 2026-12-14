import { CANDIDATES_JS } from "./candidates.js";

/** Name of the window flag that tells the capture script to stop reporting (see `CAPTURE_OFF`) */
const OFF_KEY = "samurai.recorder.off";
/** Name of the window flag that pauses the capture script (see `CAPTURE_MUTE`) */
const MUTED_KEY = "samurai.recorder.muted";

/** Name of the window counter that tells a document's capture scripts which run is the current one */
const RUN_KEY = "samurai.recorder.run";

/**
 * Function declaration installed as a preload script, called as `(send)` where `send` is the recorder's
 * channel. `send` stays in this closure and is never put on the page's window, so a page script cannot
 * report anything. A second run in a document that was recorded before (a new recording) adds its own
 * listeners; those of the earlier run go quiet, as their run is no longer the current one.
 * Reports what the tester does in the top-level document:
 *
 * - `{ type: "click", target, candidates, unique, textEntry }`: a click, retargeted to the nearest interactive
 *   element (a label click reports its control; the click the browser forwards to the control is dropped).
 *   On a checkbox or radio it also carries `checked`, the state the click leaves.
 * - `{ type: "select", target, candidates, option }`: a trusted `change` of a single-choice `<select>`; `option` is
 *   `{ value }`, else `{ label }`, else `{ index }` of the chosen option.
 * - `{ type: "input", target, candidates, value, secret, secretName }`: text typed into a field. Password
 *   values never leave the page: `secret` is set and `value` is left out.
 * - `{ type: "press", target, candidates, unique, pressed }`: Enter, Tab or Escape (Enter in a button, link or textarea is a
 *   click or typing, which are reported as such).
 * - `{ type: "assert", target, candidates, text, value }`: an Alt+click, which does not reach the page.
 *   While Alt is held, the element under the pointer is outlined.
 *
 * `candidates` are locator calls for the element, most stable first (test id, role and name, label,
 * text, css, and an absolute xpath that always exists). The recorder checks each one against the page.
 * `unique` lists the candidates that matched only the element when it was clicked or pressed, before the
 * page's own handlers ran: a button the click removes (Sign in, Delete) is gone by the time the recorder checks.
 * Runs in the page's own realm; a string, so no transpiler helper can end up in it.
 */
export const CAPTURE_SOURCE = String.raw`(send) => {
  const OFF = Symbol.for("${OFF_KEY}");
  const RUN = Symbol.for("${RUN_KEY}");
  if (window !== window.top) return;
  window[OFF] = false;
  // This run's number; the listeners of an earlier run in this document stop reporting
  const run = (window[RUN] = (typeof window[RUN] === "number" ? window[RUN] : 0) + 1);
  const report = (message) => send(message);

  ${CANDIDATES_JS}

  const MUTED = Symbol.for("${MUTED_KEY}");
  const off = () => window[RUN] !== run || window[OFF] === true || window[MUTED] === true;
  let lastClick = { el: null, at: 0 };
  let lastEnter = { form: null, at: 0 };
  let outlined = null;
  let outlinedStyle = "";
  const unhighlight = () => {
    if (outlined) outlined.style.outline = outlinedStyle;
    outlined = null;
  };

  // The element the person acted on, also inside a web component's open shadow root (the document only sees the host)
  const targetOf = (event) => {
    const first = event.composedPath()[0];
    return first instanceof Element ? first : event.target;
  };

  document.addEventListener("click", (event) => {
    if (inToolbar(event)) return;
    if (off() || !event.isTrusted || !(targetOf(event) instanceof Element)) return;
    if (event.altKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      unhighlight();
      const el = targetOf(event);
      const hasValue = typeof el.value === "string" && el.tagName !== "BUTTON" && el.tagName !== "LI";
      const secret = el.tagName === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "password";
      report({
        type: "assert",
        target: el,
        candidates: candidatesOf(el),
        text: norm(el.textContent),
        ...(hasValue && !secret && { value: el.value }),
      });
      return;
    }
    const el = interactiveAt(targetOf(event));
    const now = Date.now();
    // The browser forwards a label click to its control as a second click
    if (lastClick.el === el && now - lastClick.at < 150) return;
    // An Enter in a field submits its form with a click on the submit button: the Enter is the step
    if (event.detail === 0 && el.form && el.form === lastEnter.form && now - lastEnter.at < 150) return;
    lastClick = { el, at: now };
    const candidates = candidatesOf(el);
    // A checkbox or radio click is a check or an uncheck, by the state it leaves: the browser has already flipped a
    // control that is the click's own target, while a label's click flips its control only after this listener
    const checkable = el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio");
    const checked = checkable ? (el.type === "radio" ? true : targetOf(event) === el ? el.checked : !el.checked) : undefined;
    report({ type: "click", target: el, candidates, unique: uniqueOf(el, candidates), textEntry: isTextEntry(el), ...(checked !== undefined && { checked }) });
  }, true);

  // A choice in a <select> (one that takes a single option; several are a list, which stays custom code)
  document.addEventListener("change", (event) => {
    if (inToolbar(event)) return;
    const el = targetOf(event);
    if (off() || !event.isTrusted || !(el instanceof HTMLSelectElement) || el.multiple || !el.selectedOptions.length) return;
    const chosen = el.selectedOptions[0];
    const option = chosen.value !== "" ? { value: chosen.value } : chosen.label !== "" ? { label: chosen.label } : { index: chosen.index };
    report({ type: "select", target: el, candidates: candidatesOf(el), option });
  }, true);

  document.addEventListener("input", (event) => {
    if (inToolbar(event)) return;
    const el = targetOf(event);
    if (off() || !event.isTrusted || !(el instanceof Element) || !isTextEntry(el) || el.isContentEditable) return;
    const secret = el.tagName === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "password";
    report({
      type: "input",
      target: el,
      candidates: candidatesOf(el),
      ...(secret
        ? { secret: true, secretName: el.getAttribute("name") || el.id || "" }
        : { value: el.value }),
    });
  }, true);

  // Enter, Tab and Escape change what the page does next (an Enter adds a todo and clears the field), so they are steps
  const RECORDED_KEYS = ["Enter", "Tab", "Escape"];
  // Enter on these is a click, which is recorded as one
  const ACTIVATES = "a[href],button,summary,select,input[type=button],input[type=submit],input[type=reset],input[type=checkbox],input[type=radio]";
  document.addEventListener("keydown", (event) => {
    if (inToolbar(event)) return;
    if (off() || !event.isTrusted || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (RECORDED_KEYS.indexOf(event.key) < 0 || !(targetOf(event) instanceof Element)) return;
    const el = targetOf(event);
    if (event.key === "Enter" && (el.closest(ACTIVATES) || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
    const candidates = candidatesOf(el);
    report({ type: "press", target: el, candidates, unique: uniqueOf(el, candidates), pressed: event.key });
    if (event.key === "Enter") lastEnter = { form: el.form || null, at: Date.now() };
  }, true);

  document.addEventListener("mousemove", (event) => {
    // Alt+click on the toolbar asserts nothing, so nothing there (or behind it) is outlined
    if (inToolbar(event)) return unhighlight();
    if (off() || !event.altKey || !(targetOf(event) instanceof Element) || targetOf(event) === outlined) return;
    unhighlight();
    outlined = targetOf(event);
    outlinedStyle = outlined.style.outline;
    outlined.style.outline = "2px solid #e5484d";
  }, true);
  document.addEventListener("keyup", (event) => { if (event.key === "Alt") unhighlight(); }, true);
  window.addEventListener("blur", unhighlight);
}`;

/** Run in every loaded document to stop its capture script reporting and swallowing Alt+clicks */
export const CAPTURE_OFF = `() => { window[Symbol.for("${OFF_KEY}")] = true; }`;

/** Run in every loaded document to pause its capture script (the toolbar's Pause, and while it types a value) */
export const CAPTURE_MUTE = `() => { window[Symbol.for("${MUTED_KEY}")] = true; }`;

/** Run in every loaded document to resume what `CAPTURE_MUTE` paused */
export const CAPTURE_UNMUTE = `() => { window[Symbol.for("${MUTED_KEY}")] = false; }`;
