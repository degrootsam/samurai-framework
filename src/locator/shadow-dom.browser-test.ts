import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { setContent } from "../testing/browser-fixture.js";
import { testBrowser } from "../testing/test-browser.js";
import { Snapshotter } from "../agent/snapshot.js";

let browser: Browser;
let page: Page;

before(async () => {
  ({ browser, page } = await Browser.launch(testBrowser(), {
    port: 9620,
    headless: true,
  }));
  await page.navigateTo("about:blank", "complete");
});

after(async () => {
  await browser?.close();
});

const OPTIONS = { timeout: 30000 };

// A web component with an open shadow root (and one nested in it), next to a closed one and plain page content
const HTML = `<button id="first">Before</button><div id="host"><p>Light child</p></div><div id="closed"></div>
<button id="last">After</button>`;
const SETUP = `
  const root = document.getElementById("host").attachShadow({ mode: "open" });
  root.innerHTML = '<button id="pay" data-testid="pay">Pay now</button><label>Card number <input id="card"></label>' +
    '<p class="note">Shadow text</p><slot></slot><div id="inner"></div>';
  root.getElementById("pay").addEventListener("click", () => { window.paid = (window.paid || 0) + 1; });
  root.getElementById("inner").attachShadow({ mode: "open" }).innerHTML = '<button>Nested</button>';
  document.getElementById("closed").attachShadow({ mode: "closed" }).innerHTML = '<button>Hidden away</button>';
`;

const read = (expression: string) => page.evaluate<unknown>(expression);

test(
  "every kind of locator finds elements inside open shadow roots",
  OPTIONS,
  async () => {
    await setContent(page, HTML, SETUP);
    assert.equal(
      await page.getByRole("button", { name: "Pay now" }).count(),
      1,
    );
    assert.equal(
      await page.getByRole("button", { name: /nested/i }).count(),
      1,
    );
    assert.equal(await page.getByText("Shadow text").count(), 1);
    assert.equal(await page.getByText(/shadow t/i).count(), 1);
    assert.equal(await page.getByLabel("Card number").count(), 1);
    assert.equal(await page.getByTestId("pay").count(), 1);
    assert.equal(await page.locator("#card").count(), 1);
    assert.equal(
      await page.locator("p").count(),
      2,
      "the light child and the shadow paragraph",
    );
    assert.equal(await page.getByText("Light child").count(), 1);
    assert.equal(
      await page.locator("button").count(),
      4,
      "a closed root stays closed",
    );
  },
);

test(
  "a shadow match keeps document order and a chain searches its host's shadow root",
  OPTIONS,
  async () => {
    await setContent(page, HTML, SETUP);
    const names = await page.getByRole("button").allTextContents();
    assert.deepEqual(
      names.filter((name) => name !== "Hidden away"),
      ["Before", "Pay now", "Nested", "After"],
    );
    assert.equal(
      await page
        .locator("#host")
        .getByRole("button", { name: "Pay now" })
        .count(),
      1,
    );
  },
);

test("actions reach elements inside shadow roots", OPTIONS, async () => {
  await setContent(page, HTML, SETUP);
  await page.getByRole("button", { name: "Pay now" }).click();
  assert.equal(await read("window.paid"), 1);
  await page.getByLabel("Card number").fill("4242");
  assert.equal(await page.getByLabel("Card number").inputValue(), "4242");
  assert.equal(
    await page.getByText("Shadow text").textContent(),
    "Shadow text",
  );
});

test(
  "the agent's snapshot shows a web component's content, and its references resolve to a locator",
  OPTIONS,
  async () => {
    await setContent(page, HTML, SETUP);
    const snapshots = new Snapshotter(page);
    const { text } = await snapshots.take();
    assert.match(text, /\[e\d+\] button "Pay now"/);
    assert.match(text, /\[e\d+\] textbox "Card number"/);
    assert.match(text, /\[e\d+\] button "Nested"/);
    assert.match(
      text,
      /\[e\d+\] text "Light child"/,
      "a slot shows the host's own children",
    );
    assert.doesNotMatch(text, /Hidden away/);
    const ref = /\[(e\d+)\] button "Pay now"/.exec(text)![1]!;
    const located = await snapshots.locate(ref);
    const methods = JSON.stringify(located);
    assert.match(methods, /getByRole/);
    assert.doesNotMatch(
      methods,
      /"xpath"/,
      "an xpath cannot reach into the shadow root",
    );
  },
);
