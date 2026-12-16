import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { harAnswers, parseHar } from "./har.js";

const entry = (
  method: string,
  url: string,
  response: Record<string, unknown>,
) => ({ request: { method, url, headers: [] }, response });

/** A small HAR file, as a browser's Network panel saves it */
const HAR = JSON.stringify({
  log: {
    version: "1.2",
    entries: [
      entry("GET", "https://shop.test/api/cart?b=2&a=1", {
        status: 200,
        headers: [
          { name: "Content-Type", value: "application/json" },
          { name: "Content-Length", value: "999" },
          { name: "Content-Encoding", value: "gzip" },
          { name: "Transfer-Encoding", value: "chunked" },
          { name: "Connection", value: "keep-alive" },
          { name: ":status", value: "200" },
          { name: "X-Tag", value: "a" },
          { name: "x-tag", value: "b" },
        ],
        content: { mimeType: "application/json", text: '{"items":2}' },
      }),
      entry("get", "https://shop.test/logo.png", {
        status: 200,
        headers: [],
        content: {
          mimeType: "image/png",
          text: Buffer.from([137, 80, 78, 71]).toString("base64"),
          encoding: "base64",
        },
      }),
      entry("POST", "https://shop.test/api/orders", {
        status: 201,
        headers: [],
        content: { text: "first" },
      }),
      entry("POST", "https://shop.test/api/orders", {
        status: 201,
        headers: [],
        content: { text: "second" },
      }),
      // Blocked in the browser: it never got an answer
      entry("GET", "https://ads.test/x.js", {
        status: 0,
        headers: [],
        content: {},
      }),
    ],
  },
});

describe("parseHar", () => {
  test("reads the entries that got an answer, without the headers a replay cannot keep", () => {
    const entries = parseHar(HAR)!;
    assert.equal(entries.length, 4);
    const [cart, logo] = entries;
    assert.equal(cart!.method, "GET");
    assert.deepEqual(cart!.answer.headers, {
      "content-type": "application/json",
      "x-tag": "a, b",
    });
    assert.equal(cart!.answer.status, 200);
    assert.equal(String(cart!.answer.body), '{"items":2}');
    assert.equal(cart!.answer.contentType, "application/json");
    assert.equal(logo!.method, "GET");
    assert.deepEqual([...logo!.answer.body], [137, 80, 78, 71]);
  });

  test("refuses what is not a HAR file", () => {
    for (const text of [
      "not json",
      "[]",
      '{"log":{}}',
      '{"log":{"entries":{}}}',
      '{"log":{"entries":[{"request":{"url":"x"},"response":{}}]}}',
      '{"log":{"entries":[{"request":{"method":"GET","url":"x"}}]}}',
    ])
      assert.equal(parseHar(text), undefined, text);
    assert.deepEqual(parseHar('{"log":{"entries":[]}}'), []);
  });
});

describe("harAnswers", () => {
  test("matches on method and URL, whatever the order of the query parameters", () => {
    const answer = harAnswers(parseHar(HAR)!);
    assert.equal(
      String(answer("GET", "https://shop.test/api/cart?a=1&b=2")?.body),
      '{"items":2}',
    );
    assert.equal(
      answer("GET", "https://shop.test/api/cart?a=1&b=2#top")?.status,
      200,
    );
    assert.equal(
      answer("POST", "https://shop.test/api/cart?a=1&b=2"),
      undefined,
    );
    assert.equal(answer("GET", "https://shop.test/api/cart"), undefined);
    assert.equal(answer("GET", "https://ads.test/x.js"), undefined);
  });

  test("answers the same request with each entry in turn, then the last one again", () => {
    const answer = harAnswers(parseHar(HAR)!);
    const orders = () =>
      String(answer("post", "https://shop.test/api/orders")?.body);
    assert.deepEqual(
      [orders(), orders(), orders()],
      ["first", "second", "second"],
    );
    // Each replay starts at the first entry again
    assert.equal(
      String(
        harAnswers(parseHar(HAR)!)("POST", "https://shop.test/api/orders")
          ?.body,
      ),
      "first",
    );
  });
});
