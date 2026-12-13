import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import { Browser } from "../../browser/browser.js";
import type Page from "../../browser/page.js";
import { parseSpec } from "../../steps/parse.js";
import type { Step } from "../../steps/model.js";
import type { BiDiConnector } from "../../transport/bidi-connection.js";
import { testBrowser } from "../../testing/test-browser.js";
import { applyRecorderEvent } from "../apply.js";
import type { Recorder, RecorderEvent } from "../recorder.js";
import { HOOK, toolbarDriver, waitFor } from "./recorder-toolbar-fixture.js";

let browser: Browser;
let page: Page;
let connector: BiDiConnector;
let projectDir: string;
let recorder: Recorder | undefined;

const HTML = `data:text/html,<title>Order placed</title><p data-testid="total" data-order-id="4812">€ 59,90 incl. VAT</p>`;

before(async () => {
  projectDir = await mkdtemp(path.join(tmpdir(), "samurai-store-value-"));
  ({ browser, page } = await Browser.launch(testBrowser(), {
    port: 9621,
    headless: true,
  }));
  connector = (page as unknown as { biDiConnector: BiDiConnector })
    .biDiConnector;
});

afterEach(async () => {
  await recorder?.stop();
  recorder = undefined;
});

after(async () => {
  try {
    await browser?.close().catch(() => {});
  } finally {
    await rm(projectDir, { recursive: true, force: true });
  }
});

const OPTIONS = { timeout: 60000 };
const { inSandbox, press, viewState, typeInto } = toolbarDriver(() => ({
  page,
  connector,
}));

/** Records with a toolbar and these secrets; `source()` is the spec the steps make */
async function record(secrets: Record<string, string> = {}) {
  const events: RecorderEvent[] = [];
  recorder = await page.record({
    onEvent: (event) => events.push(event),
    initialGoto: false,
    toolbar: {
      environment: "dev",
      canAddVariables: true,
      variables: {},
      secrets,
      secretsIgnored: true,
      screenshots: 0,
      projectDir,
    },
  });
  await waitFor(
    async () => (await viewState())?.environment === "dev",
    "the toolbar's first state",
  );
  const source = () => {
    let spec = `test("t", async ({ page }) => {\n});\n`;
    for (const event of events) spec = applyRecorderEvent(spec, 0, event);
    return spec;
  };
  const steps = (): Step[] =>
    parseSpec(source())[0]!.steps.map(({ step }) => step);
  return { source, steps };
}

/** The text of the first element matching `selector` in the open panel, null when there is none */
const panelText = (selector: string) =>
  inSandbox<string | null>(
    `(selector) => { const el = ${HOOK}.root.querySelector(".panel " + selector); return el ? el.textContent : null; }`,
    selector,
  );

/** Opens Store a value and picks the total */
async function pickTotal() {
  await press("store");
  assert.equal(await inSandbox(`() => ${HOOK}.picking()`), true);
  await inSandbox(
    `() => { ${HOOK}.press("pick", { target: document.querySelector('[data-testid="total"]') }); }`,
  );
  await waitFor(
    async () => (await panelText(".h small")) !== null,
    "the picked element in the panel",
  );
}

test(
  "Store a value: pick, name, pattern, store records a const the later steps can use",
  OPTIONS,
  async () => {
    await page.navigateTo(HTML, "complete");
    const { source, steps } = await record();
    await pickTotal();

    await typeInto("storeName", "total");
    await typeInto("storePattern", "(\\d+[.,]\\d+)");
    assert.equal(await panelText(".store-match"), "Pattern matches: 59,90");
    await press("store-save");
    await waitFor(() => steps().length === 1, "the store step");

    assert.match(
      source(),
      /const total = \(await page\..+\.innerText\(\)\)\?\.match\(\/\(\\d\+\[\.,\]\\d\+\)\/\)\?\.\[1\] \?\? "";/,
    );
    assert.equal(steps()[0]!.kind, "store");
    await waitFor(
      async () => (await panelText(".h")) === null,
      "the panel to close",
    );
  },
);

test(
  "Store a value refuses a name it can't take, and stores an attribute",
  OPTIONS,
  async () => {
    await page.navigateTo(HTML, "complete");
    const { steps } = await record();
    await pickTotal();

    await typeInto("storeName", "order total");
    await press("store-save");
    await waitFor(
      async () =>
        (await panelText(".field-error")) ===
        "Use letters, digits and _, starting with a letter",
      "the name error",
    );
    assert.deepEqual(steps(), []);

    await inSandbox(
      `() => { const select = ${HOOK}.root.querySelector('[data-field="storeFrom"]'); select.value = "attribute"; select.dispatchEvent(new Event("change", { bubbles: true })); }`,
    );
    await typeInto("storeName", "orderId");
    await press("store-save");
    await waitFor(() => steps().length === 1, "the store step");
    const [step] = steps();
    assert.equal(step?.kind === "store" && step.source.from, "attribute");
  },
);
