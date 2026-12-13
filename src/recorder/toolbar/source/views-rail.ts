/** Views: the chip and the rail. A slice of the toolbar function: it shares one closure with its neighbours, see `../source.ts`. */
export const VIEWS_RAIL_JS = String.raw`  // ---- Views ----
  const toolOn = (tool) =>
    tool === "assert" || tool === "output" || tool === "store" ? (ui.picking && ui.pickFor === tool) || ui.panel === tool
      : tool === "insert" ? ui.panel === "insert" || ui.panel === "new" : ui.panel === tool;

  const dotClass = () => replaying() ? "dot replay" : paused() ? "dot pause" : "dot";

  const chipView = () =>
    h("div", { class: "chip" },
      h("span", { "data-grip": true, title: "Drag to move" }, "⋮⋮"),
      h("span", { class: dotClass() }),
      replaying() ? state.replay : (paused() ? "Paused" : "Rec") + " · " + state.steps + (state.steps === 1 ? " step" : " steps"),
      h("button", { class: "chev", "data-action": "expand", title: "Expand" }, "⌄"));

  const railView = () => {
    const tool = (action, icon, label) =>
      h("button", { class: toolOn(action) ? "b on" : "b", "data-action": action, disabled: paused() || replaying() }, ico(icon), label);
    return h("div", { class: paused() || replaying() || state.resumeQuestion ? "rail wide" : "rail" },
      h("div", { class: "top" },
        h("span", { "data-grip": true, title: "Drag to move" }, "⋮⋮⋮"),
        h("button", { class: "chev", "data-action": "collapse", title: "Collapse" }, "⌃")),
      h("div", { class: "st" }, h("span", { class: dotClass() }), replaying() ? state.replay : paused() ? "Paused" : "Recording"),
      paused() && h("div", { class: "note" }, "Nothing you do now is recorded."),
      state.resumeQuestion && [
        h("div", { class: "note" }, "Add a step that opens this page?"),
        h("div", { class: "ask" },
          h("button", { class: "yes", "data-action": "resume-yes" }, "Yes"),
          h("button", { "data-action": "resume-no" }, "No")),
      ],
      h("div", { class: "sep" }),
      paused()
        ? h("button", { class: "b on", "data-action": "resume" }, ico("▶"), "Resume")
        : h("button", { class: "b", "data-action": "pause", disabled: replaying() }, ico("❚❚"), "Pause"),
      tool("assert", "✓", "Assert"),
      ui.picking && ui.pickFor === "assert" && h("div", { class: "note" }, "Click an element · Esc cancels"),
      tool("output", "⇥", "Output"),
      ui.picking && ui.pickFor === "output" && h("div", { class: "note" }, "Click an element · Esc cancels"),
      tool("store", "≔", "Store a value"),
      ui.picking && ui.pickFor === "store" && h("div", { class: "note" }, "Click an element · Esc cancels"),
      tool("page", "⌂", "Page"),
      tool("insert", "{x}", "Insert"),
      tool("wait", "⏱", "Wait"),
      tool("screenshot", "◉", "Screenshot"),
      h("div", { class: "sep" }),
      h("button", { class: "b stop", "data-action": "stop" }, ico("■"), "Stop"));
  };
`;
