/**
 * Page-side: `isSecret(el, selectors)` is true for a field whose value must never leave the page: a password
 * input, a one-time code or card field (by `autocomplete`), or an element matching one of the caller's selectors.
 */
export const SECRET_JS = String.raw`
  const isSecret = (el, selectors) => {
    if (el.localName === "input" && (el.getAttribute("type") || "").toLowerCase() === "password") return true;
    if (/password|one-time-code|cc-/i.test(el.getAttribute("autocomplete") || "")) return true;
    for (const selector of selectors) {
      try { if (el.matches(selector)) return true; } catch (error) { /* a bad selector hides nothing */ }
    }
    return false;
  };`;
