import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { testBrowser } from "../testing/test-browser.js";
import { expect } from "../assert/expect.js";
import { Snapshotter } from "../agent/snapshot.js";
import { locatorToSource } from "../steps/emit.js";

let browser: Browser;
let page: Page;
let site: Server;
let other: Server;
let base = "";
let otherBase = "";

// The page, and a payment form on another origin (another port) that it embeds
const PAGES: Record<string, string> = {
  "/": `<h1>Checkout</h1><iframe id="pay" title="Payment" src="OTHER/card"></iframe>
<iframe id="local" srcdoc="<button onclick='this.textContent = &quot;Clicked&quot;'>Inside</button><iframe id=deeper srcdoc='<p>Deep text</p>'></iframe>"></iframe>
<script>setTimeout(() => { const late = document.createElement("iframe"); late.id = "late"; late.srcdoc = "<button>Late button</button>"; document.body.append(late); }, 700);</script>`,
  "/card": `<label>Card number <input id="number"></label><button onclick="document.getElementById('status').textContent = 'Paid ' + document.getElementById('number').value">Pay</button><p id="status"></p>`,
};

const serve = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve(
        `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      ),
    ),
  );

before(async () => {
  other = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(PAGES[req.url ?? "/"] ?? "");
  });
  otherBase = (await serve(other)).replace("127.0.0.1", "localhost");
  site = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end((PAGES[req.url ?? "/"] ?? "").replace("OTHER", otherBase));
  });
  base = await serve(site);
  ({ browser, page } = await Browser.launch(testBrowser(), {
    port: 9622,
    headless: true,
  }));
});

after(async () => {
  await browser?.close();
  site?.close();
  other?.close();
});

const OPTIONS = { timeout: 40000 };

test(
  "a frame locator fills and clicks inside an iframe of another site",
  OPTIONS,
  async () => {
    await page.navigateTo(`${base}/`, "complete");
    const card = page.frameLocator("#pay");
    await card.getByLabel("Card number").fill("4242");
    await card.getByRole("button", { name: "Pay" }).click();
    assert.equal(await card.locator("#status").textContent(), "Paid 4242");
    assert.equal(
      await page.getByRole("button", { name: "Pay" }).count(),
      0,
      "the page itself has no Pay button",
    );
  },
);

test(
  "contentFrame, nested frames and a frame that comes late",
  OPTIONS,
  async () => {
    await page.navigateTo(`${base}/`, "complete");
    const local = page.getByTitle("Payment").contentFrame();
    await local.getByLabel("Card number").fill("1");
    const inside = page.frameLocator("#local");
    await inside.getByRole("button", { name: "Inside" }).click();
    await expect(inside.getByText("Clicked")).toHaveCount(1);
    await expect(
      inside.frameLocator("#deeper").getByText("Deep text"),
    ).toHaveCount(1);
    await page
      .frameLocator("#late")
      .getByRole("button", { name: "Late button" })
      .click();
    assert.match(
      page.frameLocator("#late").getByRole("button").selector,
      /^css=#late >> role=button$/,
    );
  },
);

test(
  "the agent's snapshot lists what is in each frame, and a reference there acts in the frame",
  OPTIONS,
  async () => {
    await page.navigateTo(`${base}/`, "complete");
    await page.frameLocator("#pay").getByLabel("Card number").waitFor();
    const snapshots = new Snapshotter(page);
    const { text } = await snapshots.take();
    assert.match(
      text,
      /\[e\d+\] frame "Payment"\n {2}\[f1e\d+\] text "Card number"\n {4}\[f1e\d+\] textbox "Card number"/,
    );
    assert.match(text, /\[f\d+e\d+\] text "Deep text"/, "a frame in a frame");
    const ref = /\[(f1e\d+)\] textbox "Card number"/.exec(text)![1]!;
    const located = await snapshots.locate(ref);
    assert.equal(
      locatorToSource(located.spec),
      `page.frameLocator("#pay").getByRole("textbox", { name: "Card number" }).withFallbacks(page.frameLocator("#pay").getByLabel("Card number"), page.frameLocator("#pay").getByCss("#number"))`,
    );
    await located.locator.fill("4000");
    assert.equal(
      await page.frameLocator("#pay").locator("#number").inputValue(),
      "4000",
    );
    await located.locator.focus();
    assert.deepEqual((await snapshots.locateFocused()).spec.frames, ["#pay"]);
  },
);
