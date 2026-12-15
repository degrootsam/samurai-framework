import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  forbiddenHost,
  hostAllowed,
  navigationPolicy,
  stoppedMessage,
} from "./navigation-policy.js";

describe("navigationPolicy (SAMURAI_NAVIGATION_*)", () => {
  it("checks nothing when no hosts are set, or only blanks", () => {
    assert.equal(navigationPolicy({}), undefined);
    assert.equal(navigationPolicy({ SAMURAI_NAVIGATION_HOSTS: "" }), undefined);
    assert.equal(
      navigationPolicy({
        SAMURAI_NAVIGATION_HOSTS: " , ",
        SAMURAI_NAVIGATION_MODE: "stop",
      }),
      undefined,
    );
  });

  it("reads the hosts in lower case, without ports, spaces or a trailing dot", () => {
    assert.deepEqual(
      navigationPolicy({
        SAMURAI_NAVIGATION_HOSTS:
          " Example.com , *.Shop.Example.org:8443,localhost:3000, [::1]:8080,test.nl.",
      })?.hosts,
      ["example.com", "*.shop.example.org", "localhost", "[::1]", "test.nl"],
    );
  });

  it("warns by default, stops when told, and warns on a mode it does not know", () => {
    const hosts = { SAMURAI_NAVIGATION_HOSTS: "example.com" };
    assert.equal(navigationPolicy(hosts)?.mode, "warn");
    assert.equal(
      navigationPolicy({ ...hosts, SAMURAI_NAVIGATION_MODE: "stop" })?.mode,
      "stop",
    );
    assert.equal(
      navigationPolicy({ ...hosts, SAMURAI_NAVIGATION_MODE: " STOP " })?.mode,
      "stop",
    );
    assert.equal(
      navigationPolicy({ ...hosts, SAMURAI_NAVIGATION_MODE: "block" })?.mode,
      "warn",
    );
  });

  it("takes the report file when one is named", () => {
    const hosts = { SAMURAI_NAVIGATION_HOSTS: "example.com" };
    assert.equal(navigationPolicy(hosts)?.report, undefined);
    assert.equal(
      navigationPolicy({ ...hosts, SAMURAI_NAVIGATION_REPORT: "/r/nav.jsonl" })
        ?.report,
      "/r/nav.jsonl",
    );
    assert.equal(
      navigationPolicy({ ...hosts, SAMURAI_NAVIGATION_REPORT: " " })?.report,
      undefined,
    );
  });
});

describe("hostAllowed", () => {
  const patterns = ["example.com", "*.shop.test"];

  it("an exact entry allows that host only", () => {
    assert.ok(hostAllowed("example.com", patterns));
    assert.ok(hostAllowed("EXAMPLE.com", patterns));
    assert.ok(!hostAllowed("www.example.com", patterns));
    assert.ok(!hostAllowed("example.com.evil.test", patterns));
    assert.ok(!hostAllowed("notexample.com", patterns));
  });

  it("a wildcard entry allows the host itself and every host under it", () => {
    assert.ok(hostAllowed("shop.test", patterns));
    assert.ok(hostAllowed("www.shop.test", patterns));
    assert.ok(hostAllowed("a.b.shop.test", patterns));
    assert.ok(!hostAllowed("evilshop.test", patterns));
    assert.ok(!hostAllowed("shop.test.evil", patterns));
  });
});

describe("forbiddenHost", () => {
  const policy = { hosts: ["example.com", "*.example.org", "[::1]"] };

  it("lets allowed hosts through, whatever the port, path or case", () => {
    assert.equal(forbiddenHost("https://example.com/a?b=1", policy), undefined);
    assert.equal(forbiddenHost("http://EXAMPLE.com:8080/", policy), undefined);
    assert.equal(forbiddenHost("https://www.example.org/", policy), undefined);
    assert.equal(forbiddenHost("http://[::1]:3000/", policy), undefined);
  });

  it("names the host of a URL that is not allowed", () => {
    assert.equal(forbiddenHost("https://evil.test/x", policy), "evil.test");
    assert.equal(
      forbiddenHost("https://www.example.com/", policy),
      "www.example.com",
    );
  });

  it("never checks about:, data:, blob: and file: URLs", () => {
    for (const url of [
      "about:blank",
      "data:text/html,<p>hi</p>",
      "blob:https://evil.test/0f1e",
      "file:///home/user/page.html",
    ])
      assert.equal(forbiddenHost(url, policy), undefined, url);
  });

  it("counts a URL it cannot read as not allowed", () => {
    assert.equal(forbiddenHost("not a url", policy), "");
  });
});

it("the stop message names the full URL", () => {
  assert.equal(
    stoppedMessage("https://evil.test/login?next=%2F"),
    "Stopped: the test opened https://evil.test/login?next=%2F, which isn't a verified address.",
  );
});
