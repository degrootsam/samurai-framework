import { LOGIN_TEXT } from "../login-text.js";

/**
 * Views: Pick login check, while recording an auth fixture's login test: the hint bar, the label shown over a hovered
 * element and the question for a picked one. A slice of the toolbar function: it shares one closure with its
 * neighbours, see `../source.ts`.
 */
export const VIEWS_LOGIN_JS = String.raw`  // ---- Pick login check ----
  const LOGIN = ${JSON.stringify(LOGIN_TEXT)};
  const SVG = "http://www.w3.org/2000/svg";
  // A 24-unit line icon: a circle with these paths
  const lineIcon = (cls, paths) => {
    const svg = document.createElementNS(SVG, "svg");
    for (const [name, value] of [["viewBox", "0 0 24 24"], ["width", "16"], ["height", "16"], ["aria-hidden", "true"], ["class", cls]]) svg.setAttribute(name, value);
    const circle = document.createElementNS(SVG, "circle");
    for (const [name, value] of [["cx", "12"], ["cy", "12"], ["r", "10"]]) circle.setAttribute(name, value);
    svg.append(circle);
    for (const d of paths) {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  };
  const crosshair = () => lineIcon("lico", ["M22 12h-4M6 12H2M12 6V2M12 22v-4"]);
  const checked = () => lineIcon("lico done", ["m9 12 2 2 4-4"]);
  const failed = () => lineIcon("lico fail", ["m15 9-6 6", "m9 9 6 6"]);

  // How the toolbar names a hovered element: its first locator that finds only it, as the panels label a pick
  const hoverLabel = (el) => {
    const candidates = candidatesOf(el);
    const call = uniqueOf(el, candidates)[0] || candidates[0];
    if (!call) return "";
    const q = (text) => '"' + text + '"';
    if (call.method === "getByRole") return call.role + " " + q(call.name);
    if (call.method === "getByLabel") return "label " + q(call.text);
    if (call.method === "getByText") return "text " + q(call.text);
    if (call.method === "getByTestId") return 'test id "' + call.testId + '"';
    if (call.method === "getByCss") return call.css;
    return call.xpath;
  };
  const tag = h("div", { class: "tag", hidden: true });
  const showTag = (el) => {
    const r = el.getBoundingClientRect();
    tag.textContent = hoverLabel(el);
    tag.hidden = !tag.textContent;
    const top = r.top - 26 >= 0 ? r.top - 26 : r.bottom + 6;
    tag.style.left = Math.max(0, r.left - 2) + "px";
    tag.style.top = top + "px";
  };
  const hideTag = () => { tag.hidden = true; };

  const hintBar = h("div", { class: "hintbar ui", hidden: true });
  root.append(tag, hintBar);
  const loginPicking = () => ui.picking && ui.pickFor === "login";
  const barButton = (action, label, icon) =>
    h("button", { class: "hb", "data-action": action, disabled: !usable() || replaying() }, icon, label);
  const loginBarView = () => {
    const login = state.loginCheck;
    if (loginPicking()) return [crosshair(), h("span", { class: "hl now" }, LOGIN.picking + " ", h("span", { class: "dim" }, LOGIN.cancels))];
    if (login.picked) {
      return [
        checked(),
        h("span", { class: "hl" }, LOGIN.picked[0], h("span", { class: "now" }, login.picked + LOGIN.visible), LOGIN.picked[1]),
        barButton("login-pick", LOGIN.change),
      ];
    }
    return [
      crosshair(),
      h("span", { class: "hl" }, LOGIN.recording[0], h("span", { class: "now" }, login.fixtureLabel), LOGIN.recording[1]),
      barButton("login-pick", LOGIN.pick, crosshair()),
    ];
  };
  const renderHintBar = () => {
    const shown = Boolean(state.loginCheck) && !state.collapsed;
    hintBar.hidden = !shown;
    hintBar.replaceChildren(...(shown ? loginBarView() : []));
  };

  const loginPanel = () => {
    const l = ui.login;
    const info = l.info;
    if (!info) return [h("span", { class: "lwait" }, h("span", { class: "lspin" }), LOGIN.finding[0] + l.label + LOGIN.finding[1])];
    if (!info.ok) return [h("span", { class: "lerr" }, failed(), h("span", null, LOGIN.notFound))];
    return [
      h("span", { class: "lqq" }, LOGIN.question[0] + info.label + LOGIN.question[1]),
      h("code", { class: "login-locator" }, info.locator),
      h("span", { class: "lx" }, LOGIN.explain),
      l.error && h("span", { class: "lerr" }, l.error),
      h("div", { class: "lbtns" },
        h("button", { class: "lprimary", "data-action": "login-use", disabled: ui.busy }, LOGIN.use),
        h("button", { class: "lsecondary", "data-action": "login-another" }, LOGIN.another)),
    ];
  };
`;
