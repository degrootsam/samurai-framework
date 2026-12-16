import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { phaseSummary } from "./fixture-check-summary.js";

describe("phaseSummary", () => {
  it("lists the requests a code fixture made in the phase, without statuses", () => {
    assert.equal(
      phaseSummary("setup", {
        requests: ["POST /orders", "POST /orders/4812/pay"],
      }),
      "POST /orders, POST /orders/4812/pay",
    );
    assert.equal(
      phaseSummary("teardown", { requests: ["DELETE /orders/4812"] }),
      "DELETE /orders/4812",
    );
  });

  it("says nothing for a setup that did nothing, and so for a teardown", () => {
    assert.equal(phaseSummary("setup", { requests: [] }), undefined);
    assert.equal(
      phaseSummary("teardown", { requests: [] }),
      "Nothing to clean up",
    );
  });

  it("takes what an app-made fixture reported for its setup", () => {
    assert.equal(
      phaseSummary("setup", {
        kind: "auth",
        requests: ["GET /api/me"],
        reported: "Logged in, check passed",
      }),
      "Logged in, check passed",
    );
    assert.equal(
      phaseSummary("setup", {
        kind: "network",
        requests: [],
        reported: "2 rules applied",
      }),
      "2 rules applied",
    );
    assert.equal(
      phaseSummary("setup", { kind: "auth", requests: [] }),
      undefined,
    );
  });

  it("removes a network fixture's rules in its teardown, and an auth fixture's has nothing to clean up", () => {
    assert.equal(
      phaseSummary("teardown", { kind: "network", requests: [] }),
      "Rules removed",
    );
    // A HAR file's replay has no rules to remove
    assert.equal(
      phaseSummary("teardown", { kind: "network", requests: [], har: true }),
      "Nothing to clean up",
    );
    assert.equal(
      phaseSummary("teardown", { kind: "auth", requests: [] }),
      "Nothing to clean up",
    );
  });
});
