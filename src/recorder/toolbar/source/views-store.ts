/** Views: the Store a value panel. A slice of the toolbar function: it shares one closure with its neighbours, see `../source.ts`. */
export const VIEWS_STORE_JS = String.raw`  // ---- Store a value ----
  const STORE_FROM = [["text", "Text"], ["value", "Value"], ["attribute", "Attribute"], ["url", "URL"], ["title", "Title"]];
  // What the step reads, as its statement does: the element's text, value or attribute, or the page's URL or title
  const storeRead = (s) => {
    const info = s.info;
    if (s.from === "url") return location.href;
    if (s.from === "title") return document.title;
    if (s.from === "value") return info.value === undefined ? "" : info.value;
    if (s.from === "attribute") {
      const found = info.attributes.find((at) => at.name === s.attribute);
      return found ? found.value : "";
    }
    return info.text;
  };
  // What the pattern keeps of the read, as the statement's match does: its first group, else the whole match
  const storeMatch = (s) => {
    const pattern = s.pattern.trim();
    let re;
    try { re = new RegExp(pattern); } catch (err) { return { error: "Not a valid pattern" }; }
    const grouped = new RegExp(pattern + "|").exec("").length > 1;
    const match = re.exec(storeRead(s));
    if (!match) return { error: "No match" };
    const kept = match[grouped ? 1 : 0];
    return { value: kept === undefined ? "" : kept };
  };
  const storeUnavailable = (info, from) =>
    (from === "value" && info.value === undefined) || (from === "attribute" && info.attributes.length === 0);
  const storePanel = () => {
    const s = ui.store;
    const info = s.info;
    const head = h("div", { class: "h stack" }, "Store a value", info && info.ok && h("small", null, "From ", h("code", { title: info.label }, info.label)));
    if (!info) return [head, h("div", { class: "msg" }, "…")];
    if (!info.ok) return [head, h("div", { class: "err" }, info.error)];
    const matched = s.pattern.trim() && storeMatch(s);
    return [
      head,
      h("div", { class: "lbl" }, "Store"),
      h("div", { class: "f" },
        h("select", { class: "in", "data-field": "storeFrom" }, STORE_FROM.map(([from, label]) => {
          const option = h("option", { value: from, disabled: storeUnavailable(info, from) }, label);
          option.selected = from === s.from;
          return option;
        }))),
      s.from === "attribute" && [
        h("div", { class: "lbl" }, "Attribute"),
        h("div", { class: "f" },
          h("select", { class: "in", "data-field": "storeAttribute" }, info.attributes.map((at) => {
            const option = h("option", { value: at.name }, at.name);
            option.selected = at.name === s.attribute;
            return option;
          }))),
      ],
      h("div", { class: "lbl" }, "Name"),
      h("div", { class: "f" }, h("input", { type: "text", class: "in code", "data-field": "storeName", value: s.name, "data-enter": "store-save", autocomplete: "off", spellcheck: "false" })),
      s.nameError && h("div", { class: "field-error" }, s.nameError),
      h("div", { class: "lbl" }, "Pattern (optional)"),
      h("div", { class: "f" }, h("input", { type: "text", class: "in code", "data-field": "storePattern", value: s.pattern, "data-enter": "store-save", autocomplete: "off", spellcheck: "false" })),
      matched && (matched.error
        ? h("div", { class: "warn store-match" }, matched.error)
        : h("div", { class: "msg store-match" }, "Pattern matches: ", h("code", null, matched.value))),
      s.error && h("div", { class: "err" }, s.error),
      h("div", { class: "foot plain" },
        h("button", { class: "cancel", "data-action": "store-cancel" }, "Cancel"),
        h("button", { class: "add", "data-action": "store-save", disabled: ui.busy || !s.name.trim() }, "Store")),
    ];
  };
`;
