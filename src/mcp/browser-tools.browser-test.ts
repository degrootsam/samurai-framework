import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resetSecrets } from "../config/mask.js";
import { browserConfig } from "../testing/test-browser.js";
import { createMcpServer, type SamuraiMcpServer } from "./server.js";

const PORT = 9614;
const SECRET = "mcp-s3cret-Value-91";
const OPTIONS = { timeout: 90000 };

const PAGE = `<!doctype html><title>Shop</title><h1>Shop</h1>
  <label for="email">Email</label><input id="email">
  <label for="pw">Password</label><input id="pw" type="password">
  <button id="go" onclick="document.getElementById('note').textContent='Sent'">Continue</button>
  <p id="note">Ready</p>`;

let app: Server;
let other: Server;
let appOrigin = "";
let otherOrigin = "";
let mcp: SamuraiMcpServer;
let client: Client;

const listen = (body: string) =>
  new Promise<[Server, string]>((resolve) => {
    const server = createServer((_request, response) => {
      response.setHeader("content-type", "text/html");
      response.end(body);
    }).listen(0, "127.0.0.1", () =>
      resolve([
        server,
        `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      ]),
    );
  });

type Content = {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
};
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: Content[];
    isError?: boolean;
  };
  return { ...result, text: result.content[0]?.text ?? "" };
};
const refOf = (snapshot: string, pattern: RegExp) => {
  const found = pattern.exec(snapshot);
  assert.ok(found, `${pattern} is in the snapshot:\n${snapshot}`);
  return found[1]!;
};

before(async () => {
  [app, appOrigin] = await listen(PAGE);
  [other, otherOrigin] = await listen("<h1>Elsewhere</h1>");
  process.env.SAMURAI_SECRET_PASSWORD = SECRET;
  const dir = mkdtempSync(path.join(os.tmpdir(), "mcp-browser-"));
  mcp = createMcpServer({
    projectDir: dir,
    config: { ...browserConfig(), baseURL: appOrigin },
    dataDir: path.join(dir, "data"),
    port: PORT,
    headless: true,
    secrets: ["PASSWORD"],
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([
    mcp.server.connect(serverSide),
    client.connect(clientSide),
  ]);
});

after(async () => {
  await mcp?.close();
  delete process.env.SAMURAI_SECRET_PASSWORD;
  resetSecrets();
  app?.close();
  other?.close();
});

test(
  "open_browser, snapshot, act, use_secret, expect, screenshot and close_browser on a local page",
  OPTIONS,
  async (t) => {
    t.after(() => call("close_browser"));
    const opened = await call("open_browser");
    assert.equal(opened.isError, undefined, opened.text);
    assert.match(opened.text, new RegExp(`on ${appOrigin}/`));
    assert.match(opened.text, /heading "Shop"/);

    const snapshot = (await call("snapshot")).text;
    const email = refOf(snapshot, /\[(e\d+)\] textbox "Email"/);
    const filled = await call("act", {
      kind: "fill",
      target: email,
      value: "ann@example.com",
    });
    assert.equal(filled.isError, undefined, filled.text);
    assert.match(
      filled.text,
      /Spec code: await page\.getByRole\("textbox", \{ name: "Email" \}\).*\.fill\("ann@example\.com"\);$/,
    );

    const password = refOf(snapshot, /\[(e\d+)\] textbox "Password"/);
    await call("act", { kind: "click", target: password });
    const typed = await call("use_secret", { name: "PASSWORD" });
    assert.equal(typed.isError, undefined, typed.text);
    assert.match(typed.text, /secrets\.PASSWORD/);
    assert.ok(!typed.text.includes(SECRET));
    const guessed = await call("act", {
      kind: "fill",
      target: password,
      value: "x",
    });
    assert.equal(guessed.isError, true);
    assert.match(guessed.text, /holds a secret; .*use_secret/);

    await call("act", {
      kind: "click",
      target: refOf(snapshot, /\[(e\d+)\] button "Continue"/),
    });
    const after = (await call("snapshot")).text;
    assert.ok(!after.includes(SECRET), "the snapshot never shows the secret");
    const checked = await call("expect", {
      target: refOf(after, /\[(e\d+)\] text "Sent"/),
      matcher: "toHaveText",
      expected: "Sent",
    });
    assert.equal(checked.isError, undefined, checked.text);
    assert.match(checked.text, /Spec code: await expect\(/);
    const wrong = await call("expect", {
      target: "page",
      matcher: "toHaveTitle",
      expected: "Not the shop",
    });
    assert.equal(wrong.isError, true);
    assert.match(wrong.text, /^expect\(\): the check did not hold on the page/);

    const picture = await call("screenshot");
    assert.equal(picture.isError, undefined, picture.text);
    assert.equal(picture.content[1]?.type, "image");
    assert.equal(picture.content[1]?.mimeType, "image/png");
    assert.ok((picture.content[1]?.data ?? "").length > 100);

    const again = await call("open_browser");
    assert.equal(again.isError, true);
    assert.match(again.text, /a browser is open already: close_browser first/);
    const run = await call("run_tests");
    assert.equal(run.isError, true);
    assert.match(run.text, /call close_browser first/);

    assert.equal((await call("close_browser")).text, "Closed the browser.");
    assert.equal((await call("snapshot")).isError, true);
  },
);

test(
  "another site is refused, at the start and later, with how to allow it",
  OPTIONS,
  async (t) => {
    t.after(() => call("close_browser"));
    const refused = await call("open_browser", { url: `${otherOrigin}/` });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /is not an allowed site .*--yes-origin/);

    const opened = await call("open_browser", { url: "/" });
    assert.equal(opened.isError, undefined, opened.text);
    const away = await call("navigate", { url: `${otherOrigin}/` });
    assert.equal(away.isError, true);
    assert.match(
      away.text,
      /^navigate\(\): No one can allow a new site .*--yes-origin/,
    );
    assert.match(
      (await call("navigate", { url: "/" })).text,
      new RegExp(`Opened ${appOrigin}/`),
    );
  },
);

test(
  "use_secret refuses a field that is not made for a secret, and says how to allow it",
  OPTIONS,
  async (t) => {
    t.after(() => call("close_browser"));
    const opened = await call("open_browser");
    await call("act", {
      kind: "click",
      target: refOf(opened.text, /\[(e\d+)\] textbox "Email"/),
    });
    const refused = await call("use_secret", { name: "PASSWORD" });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /--secret-field <css>/);
    const clicked = await call("act", {
      kind: "click",
      target: refOf(opened.text, /\[(e\d+)\] button "Continue"/),
    });
    assert.match(clicked.text, /Spec code: .*[^]*\+ \[e\d+\] text "Sent"/);
  },
);
