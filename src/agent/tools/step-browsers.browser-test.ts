import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentToolsFixture, OPTIONS, text } from "../../testing/agent-tools.js";
import { testBrowser } from "../../testing/test-browser.js";

const fx = agentToolsFixture(9823);
const { setup } = fx;
const current = testBrowser();
const other = current === "chrome" ? "firefox" : "chrome";

test(
  "act and expect write a step for some browsers when asked, through the step codec",
  OPTIONS,
  async () => {
    const run = await setup();
    assert.equal((await run.call("navigate", { url: "/" })).ok, true);
    const email = await run.ref(/\[(e\d+)\] textbox "Email"/);
    const filled = await run.call("act", {
      kind: "fill",
      target: email,
      value: "ann@example.com",
      browsers: [current],
    });
    assert.equal(filled.ok, true, text(filled));
    assert.match(
      text(filled),
      new RegExp(`if \\(browserName === "${current}"\\) \\{`),
    );
    const checked = await run.call("expect", {
      target: "page",
      matcher: "toHaveTitle",
      expected: "Shop",
      browsers: [current, other],
    });
    assert.equal(checked.ok, true, text(checked));
    const [, fill, title] = run.steps();
    assert.deepEqual(fill && "browsers" in fill && fill.browsers, [current]);
    // Every browser is every browser: written as the plain statement
    assert.equal(title && "browsers" in title, false);
    assert.match(readFileSync(run.file, "utf8"), /browserName \}\) =>/);
    const written = run.events.flatMap((e) =>
      e.type === "step" && e.event.op !== "remove" ? [e.event.step] : [],
    );
    assert.deepEqual(
      written.map((step) => ("browsers" in step ? step.browsers : undefined)),
      [undefined, [current], undefined],
    );
  },
);

test(
  "a step for other browsers only is refused, and nothing is done or written",
  OPTIONS,
  async () => {
    const run = await setup();
    await run.call("navigate", { url: "/" });
    const email = await run.ref(/\[(e\d+)\] textbox "Email"/);
    const before = readFileSync(run.file, "utf8");
    const result = await run.call("act", {
      kind: "fill",
      target: email,
      value: "x",
      browsers: [other],
    });
    assert.equal(result.ok, false);
    assert.match(text(result), new RegExp(`browsers must include ${current}`));
    assert.equal(readFileSync(run.file, "utf8"), before);
    assert.equal(await fx.page().getByLabel("Email").inputValue(), "");
  },
);
