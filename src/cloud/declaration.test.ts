import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { manifestOf } from "./archive.js";
import {
  buildDeclaration,
  flowIdsOf,
  type DeclaredFacts,
} from "./declaration.js";

const env = (name: string, baseURL: string | null, isProtected = false) => ({
  name,
  baseURL,
  protected: isProtected,
});

describe("the declaration", () => {
  const facts: DeclaredFacts = {
    frameworkVersion: "0.22.14",
    environments: [
      env("staging", "https://staging.test"),
      env("production", "https://shop.test", true),
      env("dev", "not a url"),
    ],
    groups: [
      { name: "Regression", tests: 48 },
      { name: "Smoke", tests: 12 },
    ],
    testCount: 142,
    browsers: ["chrome", "firefox", "chrome"],
  };
  const files = [
    { path: "samurai.config.ts", text: "export default {}" },
    { path: "tests/pay.spec.ts", text: "page.fill(x, secrets.ADMIN_PASSWORD)" },
    { path: "flows/order.flow.json", text: JSON.stringify({ nodes: [] }) },
  ].map((f) => ({
    file: { path: f.path, full: f.path, executable: false },
    body: Buffer.from(f.text),
  }));

  test("sends groupTests, testCount and browsers as the web editor reads them", () => {
    const d = buildDeclaration({
      archiveSize: 10,
      manifest: manifestOf(files),
      read: files,
      facts,
    });
    assert.deepEqual(d.groupTests, { Regression: 48, Smoke: 12 });
    assert.deepEqual(d.groups, ["Regression", "Smoke"]);
    assert.equal(d.testCount, 142);
    assert.deepEqual(d.browsers, ["chrome", "firefox"]);
    assert.equal(d.frameworkVersion, "0.22.14");
    assert.deepEqual(d.flows, ["order"]);
    assert.deepEqual(d.secretsUsed, ["ADMIN_PASSWORD"]);
    assert.deepEqual(d.environments, [
      env("staging", "https://staging.test"),
      env("production", "https://shop.test", true),
      env("dev", null),
    ]);
  });

  test("leaves browsers out when the config names none", () => {
    const d = buildDeclaration({
      archiveSize: 10,
      manifest: manifestOf(files),
      read: files,
      facts: { ...facts, browsers: [] },
    });
    assert.equal("browsers" in d, false);
  });

  test("finds the flows of a project by their files", () => {
    assert.deepEqual(
      flowIdsOf(["flows/a.flow.json", "flows/sub/b.flow.json", "x"]),
      ["a"],
    );
  });
});
