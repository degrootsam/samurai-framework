import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  closeFixtureCheck,
  countHarRequest,
  countNetworkRule,
  openFixtureCheck,
  reportFixture,
  shortURL,
  summarizeFixture,
} from "./fixture-check-sink.js";

describe("shortURL", () => {
  it("shows a URL under the base URL as its path", () => {
    assert.equal(
      shortURL("http://shop.test/orders?x=1", "http://shop.test"),
      "/orders?x=1",
    );
    assert.equal(shortURL("http://shop.test/", "http://shop.test/"), "/");
    assert.equal(
      shortURL("http://shop.test/app/orders", "http://shop.test/app/"),
      "/orders",
    );
    assert.equal(shortURL("http://shop.test/app", "http://shop.test/app"), "/");
  });

  it("shows any other URL whole", () => {
    assert.equal(
      shortURL("http://cdn.test/a.js", "http://shop.test"),
      "http://cdn.test/a.js",
    );
    assert.equal(
      shortURL("http://shop.test/apple", "http://shop.test/app"),
      "http://shop.test/apple",
    );
    assert.equal(
      shortURL("http://shop.test/a", undefined),
      "http://shop.test/a",
    );
  });
});

describe("the check sink", () => {
  it("hears lines, rules, replayed requests and summaries only while a check is open", () => {
    const heard: string[] = [];
    reportFixture("before");
    countNetworkRule("abort");
    countHarRequest(
      { id: "0", method: "GET", url: "/" },
      { fromFile: true, status: 200 },
    );
    summarizeFixture("too early");
    openFixtureCheck({
      line: (text) => heard.push(text),
      rule: (action) => heard.push(action),
      replay: (request, outcome) =>
        heard.push(
          `${request.method} ${request.url} ${JSON.stringify(outcome)}`,
        ),
      summary: (text) => heard.push(`summary: ${text}`),
    });
    reportFixture("logged in");
    countNetworkRule("fulfill");
    countHarRequest(
      { id: "1", method: "GET", url: "/cart" },
      { fromFile: false, blocked: true },
    );
    summarizeFixture("Logged in, check passed");
    closeFixtureCheck();
    reportFixture("after");
    summarizeFixture("too late");
    assert.deepEqual(heard, [
      "logged in",
      "fulfill",
      'GET /cart {"fromFile":false,"blocked":true}',
      "summary: Logged in, check passed",
    ]);
  });
});
