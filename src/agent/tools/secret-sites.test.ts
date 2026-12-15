import { test } from "node:test";
import assert from "node:assert/strict";
import { secretSites } from "./secret-sites.js";

test("a secret's sites are origins; with none given it has the home site", () => {
  const sites = secretSites(
    { CARD: ["https://pay.example/checkout", "https://pay.example:8443"] },
    "https://shop.example/start",
  );
  assert.deepEqual(sites("CARD"), [
    "https://pay.example",
    "https://pay.example:8443",
  ]);
  assert.deepEqual(sites("PASSWORD"), ["https://shop.example"]);
  assert.deepEqual(secretSites(undefined, undefined)("PASSWORD"), []);
});
