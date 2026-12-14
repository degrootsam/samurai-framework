import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { registerSecret, resetSecrets } from "../config/mask.js";
import { setContent } from "../testing/browser-fixture.js";
import { testBrowser } from "../testing/test-browser.js";
import { Browser } from "./browser.js";
import { takeDomSnapshot } from "./dom-snapshot.js";
import type Page from "./page.js";

let browser: Browser;
let page: Page;

before(async () => {
  ({ browser, page } = await Browser.launch(testBrowser(), {
    port: 9630,
    headless: true,
  }));
  await page.navigateTo("about:blank", "complete");
});

after(async () => {
  resetSecrets();
  await browser?.close();
});

const OPTIONS = { timeout: 30000 };

/** A 1x1 red PNG */
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

async function htmlOf(
  ...args: Parameters<typeof takeDomSnapshot> extends [Page, ...infer Rest]
    ? Rest
    : never
): Promise<string> {
  const { html } = await takeDomSnapshot(page, ...args);
  assert.ok(html !== undefined, "the page fits a snapshot");
  return html;
}

test("nothing that runs or loads is in the snapshot", OPTIONS, async () => {
  await setContent(
    page,
    `<h1 onclick="steal()">Shop &amp; <b>pay</b></h1>
     <a id="js" href="  JavaScript:steal()">Bad</a> <a id="ok" href="/cart?a=1&b=2">Cart</a>
     <form action="javascript:steal()"><button formaction="/pay">Pay now</button></form>
     <iframe src="https://example.com/frame" width="200"></iframe>
     <video src="https://example.com/v.mp4" poster="https://example.com/p.png" autoplay></video>
     <img id="set" srcset="https://example.com/a.png 2x" alt="Logo">
     <svg viewBox="0 0 10 10"><script>steal()</script><circle r="4"></circle></svg>
     <template><p>never drawn</p></template><noscript>no script</noscript>`,
    `const script = document.createElement("script"); script.textContent = "window.ran = 1"; document.body.append(script);
     const meta = document.createElement("meta"); meta.httpEquiv = "refresh"; meta.content = "9;url=https://example.com";
     document.head.append(meta);`,
  );
  const html = await htmlOf();
  assert.doesNotMatch(html, /steal|window\.ran|<script|onclick|http-equiv/i);
  assert.doesNotMatch(html, /example\.com|srcdoc|srcset|autoplay|never drawn/);
  assert.doesNotMatch(html, /<noscript|<template>/);
  assert.match(html, /<h1>Shop &amp; <b>pay<\/b><\/h1>/);
  assert.match(html, /<a id="js">Bad<\/a>/);
  assert.match(html, /<a id="ok" href="\/cart\?a=1&amp;b=2">Cart<\/a>/);
  assert.match(html, /<button formaction="\/pay">Pay now<\/button>/);
  assert.match(html, /<iframe width="200"><\/iframe>/);
  assert.match(
    html,
    /<svg viewBox="0 0 10 10"><circle r="4"><\/circle><\/svg>/,
  );
  assert.match(html, /^<html><head><meta charset="utf-8">/);
});

test(
  "form fields carry the state they have now, and secret values stay in the page",
  OPTIONS,
  async () => {
    registerSecret("API_KEY", "run-s3cret-42");
    await setContent(
      page,
      `<input id="name" value="old">
       <input id="pw" type="password">
       <input id="card" autocomplete="cc-number">
       <input id="csrf" type="hidden" value="token-123">
       <input id="agree" type="checkbox" value="yes"><input id="no" type="checkbox" checked>
       <textarea id="note">old note</textarea>
       <select id="land"><option>NL</option><option>BE</option></select>
       <p id="key">Key: run-s3cret-42</p>
       <section class="private"><p>IBAN NL00 1234</p><input id="iban" value="NL00 1234"><img src="${PIXEL}"></section>`,
      `document.getElementById("name").value = 'Ann "A" <b>';
       document.getElementById("pw").value = "hunter2-typed";
       document.getElementById("card").value = "4111 1111";
       document.getElementById("agree").checked = true;
       document.getElementById("no").checked = false;
       document.getElementById("note").value = "\\nnew <note>";
       document.getElementById("land").value = "BE";`,
    );
    const html = await htmlOf({ mask: [".private"] });
    assert.match(html, /<input id="name" value="Ann &quot;A&quot; &lt;b&gt;">/);
    assert.match(html, /<input id="pw" type="password" value="••••">/);
    assert.match(
      html,
      /<input id="card" autocomplete="cc-number" value="••••">/,
    );
    assert.match(html, /<input id="csrf" type="hidden">/);
    assert.match(
      html,
      /<input id="agree" type="checkbox" value="yes" checked="">/,
    );
    assert.match(html, /<input id="no" type="checkbox">/);
    assert.match(html, /<textarea id="note">\n\nnew &lt;note&gt;<\/textarea>/);
    assert.match(html, /<option>NL<\/option><option selected="">BE<\/option>/);
    assert.match(html, /<p id="key">Key: ••••<\/p>/);
    assert.match(
      html,
      /<section class="private"><p>••••<\/p><input id="iban" value="••••"><img[^>]*data-samurai-missing=""><\/section>/,
    );
    assert.doesNotMatch(html, /hunter2|4111|token-123|run-s3cret|NL00/);
  },
);

test(
  "styles are written out: style elements, rules added by script, adopted sheets and sheets of other origins",
  OPTIONS,
  async () => {
    await setContent(
      page,
      `<style id="own" media="screen">h1 { color: rgb(1, 2, 3); }</style><h1>Styled</h1>`,
      `document.getElementById("own").sheet.insertRule(".added::after { content: '</style><b>'; }");
       const sheet = new CSSStyleSheet(); sheet.replaceSync(".adopted { margin: 7px; }");
       document.adoptedStyleSheets = [sheet];`,
    );
    const html = await htmlOf();
    assert.match(
      html,
      /<style media="screen">(?:(?!<\/style>)[^])*h1 \{ color: rgb\(1, 2, 3\); \}/,
    );
    assert.match(html, /\.added::after \{ content: ["']<\\\/style><b>["']; \}/);
    assert.match(html, /<style>\.adopted \{ margin: 7px; \}\n<\/style>/);
    await page.evaluate("document.adoptedStyleSheets = []");
  },
);

test(
  "a secret the HTML has to escape is masked too, in text and in attributes",
  OPTIONS,
  async () => {
    registerSecret("ODD", 'p<a>s"s&w0rd-9');
    await setContent(
      page,
      `<p id="odd"></p><input id="field">`,
      `document.getElementById("odd").textContent = 'p<a>s"s&w0rd-9';
       document.getElementById("field").value = 'p<a>s"s&w0rd-9';
       document.getElementById("field").title = 'p<a>s"s&w0rd-9';`,
    );
    const html = await htmlOf();
    assert.match(html, /<p id="odd">••••<\/p>/);
    assert.match(html, /<input id="field" title="••••" value="••••">/);
    assert.doesNotMatch(html, /w0rd-9/);
    resetSecrets();
  },
);

test(
  "a same-origin frame keeps its document in srcdoc, written the same way; another frame stays a box",
  OPTIONS,
  async () => {
    registerSecret("FRAME_KEY", "frame-s3cret-1");
    await setContent(
      page,
      `<iframe id="same" width="300" height="100"></iframe><iframe id="other" src="https://example.com/x"></iframe>`,
      `const doc = document.getElementById("same").contentDocument;
       doc.open();
       doc.write('<p onclick="steal()">inner &amp; <b>bold</b></p><input type="password" value="hunter2"><span>frame-s3cret-1</span><script>steal()</script>');
       doc.close();`,
    );
    const html = await htmlOf();
    const srcdoc =
      /<iframe id="same" width="300" height="100" srcdoc="([^"]*)"><\/iframe>/.exec(
        html,
      )?.[1];
    assert.ok(srcdoc, "the same-origin frame has a srcdoc");
    const inner = srcdoc
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
    assert.match(inner, /<p>inner &amp; <b>bold<\/b><\/p>/);
    assert.match(inner, /<input type="password" value="••••">/);
    assert.match(inner, /<span>••••<\/span>/);
    assert.doesNotMatch(inner, /steal|<script|onclick|hunter2|frame-s3cret/);
    assert.match(html, /<iframe id="other"><\/iframe>/);
    resetSecrets();
  },
);

test(
  "the target is marked, with its box on the page and the attribute that names it; frames included",
  OPTIONS,
  async () => {
    await setContent(
      page,
      `<div style="height:120px"></div><button data-testid="pay-now" style="width:80px;height:30px">Pay now</button>
       <button class="twin">A</button><button class="twin">B</button>
       <iframe id="f" style="position:absolute;left:50px;top:300px;border:0" width="200" height="100"></iframe>`,
      `const doc = document.getElementById("f").contentDocument;
       doc.open(); doc.write('<body style="margin:0"><a id="inside" style="display:block;margin:10px;width:40px;height:20px">In</a></body>'); doc.close();`,
    );
    const pay = await takeDomSnapshot(page, {
      target: page.getByTestId("pay-now"),
    });
    assert.match(
      pay.html!,
      /<button data-samurai-target="" data-testid="pay-now" style="[^"]*">Pay now<\/button>/,
    );
    assert.deepEqual(pay.target?.attribute, {
      name: "data-testid",
      value: "pay-now",
    });
    assert.equal(pay.target?.box.width, 80);
    assert.equal(pay.target?.box.height, 30);
    assert.ok(pay.target!.box.y >= 120);
    // Several or none: no target
    for (const target of [page.locator(".twin"), page.getByTestId("gone")]) {
      const none = await takeDomSnapshot(page, { target });
      assert.equal(none.target, undefined);
      assert.doesNotMatch(none.html!, /data-samurai-target/);
    }
    const framed = await takeDomSnapshot(page, {
      target: page.frameLocator("#f").locator("#inside"),
    });
    assert.deepEqual(framed.target?.attribute, { name: "id", value: "inside" });
    assert.equal(Math.round(framed.target!.box.x), 60);
    assert.equal(Math.round(framed.target!.box.y), 310);
    assert.match(framed.html!, /data-samurai-target=&quot;&quot;/);
    // Nothing is left in the page
    assert.equal(
      await page.evaluate("() => Object.getOwnPropertySymbols(window).length"),
      0,
    );
  },
);

test("an open shadow root becomes a declarative one", OPTIONS, async () => {
  await setContent(
    page,
    `<div id="host"><span>light</span></div>`,
    `const root = document.getElementById("host").attachShadow({ mode: "open" });
     root.innerHTML = "<style>p { color: red; }</style><p>shadow <slot></slot></p>";`,
  );
  const html = await htmlOf();
  assert.match(
    html,
    /<div id="host"><template shadowrootmode="open"><style>p \{ color: red; \}\n<\/style><p>shadow <slot><\/slot><\/p><\/template><span>light<\/span><\/div>/,
  );
});

test(
  "images and canvases are kept as data, and one that cannot be is a box of its size",
  OPTIONS,
  async () => {
    await setContent(
      page,
      `<img id="data" src="${PIXEL}" alt="dot">
       <img id="gone" src="http://127.0.0.1:9/missing.png" style="width: 40px; height: 30px" alt="gone">
       <canvas id="c" width="4" height="4" class="chart"></canvas>`,
      `document.getElementById("c").getContext("2d").fillRect(0, 0, 2, 2);`,
    );
    const html = await htmlOf();
    assert.ok(html.includes(`<img id="data" alt="dot" src="${PIXEL}">`));
    assert.match(
      html,
      /<img id="gone" alt="gone" style="width: 40px; height: 30px;width:40px;height:30px" data-samurai-missing="">/,
    );
    assert.match(
      html,
      /<img id="c" width="4" height="4" class="chart" src="data:image\/(webp|png);base64,[^"]+">/,
    );
    assert.match(html, /img\[data-samurai-missing\]\{/);
  },
);

test(
  "the snapshot says where the page was scrolled and how large its window was",
  OPTIONS,
  async () => {
    await setContent(
      page,
      `<div style="height: 3000px">tall</div>`,
      "window.scrollTo(0, 500);",
    );
    const snapshot = await takeDomSnapshot(page);
    assert.deepEqual(snapshot.scroll, { x: 0, y: 500 });
    assert.ok(snapshot.viewport.width > 100 && snapshot.viewport.height > 100);
    assert.match(
      snapshot.html!,
      /<div id="samurai-scroll" style="position:absolute;left:0px;top:500px;[^"]*"><\/div><\/body><\/html>$/,
    );
    await page.evaluate("window.scrollTo(0, 0)");
    assert.doesNotMatch((await takeDomSnapshot(page)).html!, /samurai-scroll/);
  },
);

test("a page larger than the limit keeps no snapshot", OPTIONS, async () => {
  await setContent(page, `<p>${"long ".repeat(500)}</p>`);
  const snapshot = await takeDomSnapshot(page, { maxBytes: 1000 });
  assert.equal(snapshot.html, undefined);
  assert.equal(snapshot.tooLarge, true);
  assert.ok((await takeDomSnapshot(page, { maxBytes: 100_000 })).html);
});

test(
  "a snapshot opened as a page of its own looks like the page it was taken from",
  OPTIONS,
  async () => {
    await setContent(
      page,
      `<style>#box { width: 120px; height: 40px; background: rgb(10, 20, 30); }</style>
       <div id="box"></div><input id="who"><div id="host"></div>`,
      `document.getElementById("who").value = "Ann";
       document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<p id='deep'>deep</p>";`,
    );
    const html = await htmlOf();
    await page.navigateTo(
      `data:text/html;charset=utf-8;base64,${Buffer.from(html).toString("base64")}`,
      "complete",
    );
    const seen = await page.evaluate<Record<string, unknown>>(`(() => {
      const box = document.getElementById("box");
      return {
        width: box.getBoundingClientRect().width,
        background: getComputedStyle(box).backgroundColor,
        who: document.getElementById("who").value,
        deep: document.getElementById("host").shadowRoot?.getElementById("deep")?.textContent,
      };
    })()`);
    assert.deepEqual(seen, {
      width: 120,
      background: "rgb(10, 20, 30)",
      who: "Ann",
      deep: "deep",
    });
    await page.navigateTo("about:blank", "complete");
  },
);

/** Serves `body` as `type` on a port of its own, so two servers are two origins */
async function serve(type: string, body: () => string): Promise<Server> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": type });
    response.end(body());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}
const urlOf = (server: Server) =>
  `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

test(
  "a stylesheet the page may not read is read outside it; one that fails leaves nothing",
  OPTIONS,
  async () => {
    const css = await serve("text/css", () => "h1 { color: rgb(4, 5, 6); }");
    const site = await serve(
      "text/html",
      () =>
        `<link rel="stylesheet" media="screen" href="${urlOf(css)}/a.css"><h1>Far</h1>`,
    );
    try {
      await page.navigateTo(urlOf(site), "complete");
      const asked: string[] = [];
      const read = await htmlOf({
        readSheet: async (href) => {
          asked.push(href);
          return "h1 { color: rgb(4, 5, 6); } /* </style><script>x</script> */";
        },
      });
      assert.deepEqual(asked, [`${urlOf(css)}/a.css`]);
      assert.match(
        read,
        /<head><meta charset="utf-8"><style data-samurai="">[^<]*<\/style><style media="screen">h1 \{ color: rgb\(4, 5, 6\); \} \/\* <\\\/style><script>x<\/script> \*\/<\/style>/,
      );
      // Over the network, as a run does it
      assert.match(
        await htmlOf(),
        /<style media="screen">h1 \{ color: rgb\(4, 5, 6\); \}<\/style>/,
      );
      const failed = await htmlOf({
        readSheet: async () => {
          throw new Error("offline");
        },
      });
      assert.doesNotMatch(failed, /samurai-sheet|rgb\(4, 5, 6\)/);
      assert.match(failed, /<h1>Far<\/h1>/);
    } finally {
      await page.navigateTo("about:blank", "complete");
      css.close();
      site.close();
    }
  },
);
