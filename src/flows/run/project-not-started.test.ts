import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runFlowInProject } from "./project.js";
import { FlowReportBuilder } from "./report.js";
import { chain, harness, inRun, type N } from "../../testing/flow-project.js";

const WORKS = "login.spec.ts::works";
const FAILS = "login.spec.ts::fails nicely";
const CART = "checkout/cart.spec.ts::Cart > adds";
const MESSAGE = "Didn't start: TOKEN could not be read.";

describe("runFlowInProject: notStarted", () => {
  it("a Test node of a not-started test fails with the message without running, and the flow stops there", async () => {
    const h = harness();
    const result = await runFlowInProject({
      ...h.options,
      notStarted: { [WORKS]: MESSAGE },
      flow: chain([
        { id: "a", kind: "test", ref: { testId: WORKS } },
        { id: "b", kind: "test", ref: { testId: FAILS } },
      ]),
    });
    assert.equal(result.status, "failed");
    assert.equal(h.calls.length, 0);
    const summary = inRun(result);
    assert.equal(summary.status, "failed");
    assert.deepEqual(summary.nodes.a, {
      status: "failed",
      error: MESSAGE,
      durationMs: 0,
    });
    assert.deepEqual(summary.nodes.b, { status: "not-run" });
    // The events say the same: a start and an end with the result, no test event, nothing for the next node
    const ofA = h.events.filter((e) => "nodeId" in e && e.nodeId === "a");
    assert.deepEqual(
      ofA.map((e) => e.type),
      ["node-start", "node-end"],
    );
    const end = ofA[1] as Extract<(typeof ofA)[number], { type: "node-end" }>;
    assert.deepEqual(end.result, summary.nodes.a);
    assert.ok(!h.events.some((e) => "nodeId" in e && e.nodeId === "b"));
    // The report has it as the flow result has it
    const builder = new FlowReportBuilder({ id: "f", name: "f" });
    h.events.forEach((e) => builder.handle(e));
    const report = builder.finish(result);
    assert.deepEqual(report.tests, []);
    assert.deepEqual(report.runs[0]!.summary.nodes.a, summary.nodes.a);
  });

  it("a node set to go on after a failure lets the flow go on", async () => {
    const h = harness();
    const result = await runFlowInProject({
      ...h.options,
      notStarted: { [WORKS]: MESSAGE },
      flow: chain([
        {
          id: "a",
          kind: "test",
          ref: { testId: WORKS },
          onFailure: "continue",
        } as N,
        { id: "b", kind: "test", ref: { testId: FAILS } },
      ]),
    });
    assert.equal(result.status, "failed");
    assert.deepEqual(
      h.calls.map((c) => c.testNames),
      [["fails nicely"]],
    );
    assert.equal(inRun(result).nodes.b!.status, "passed");
  });

  it("a Group node whose group has a not-started test fails with its message without running", async () => {
    const h = harness();
    const result = await runFlowInProject({
      ...h.options,
      notStarted: { [CART]: MESSAGE },
      flow: chain([{ id: "g", kind: "group", ref: { group: "checkout" } }]),
    });
    assert.equal(h.calls.length, 0);
    assert.deepEqual(inRun(result).nodes.g, {
      status: "failed",
      error: MESSAGE,
      durationMs: 0,
    });
  });

  it("a node not run in a browser stays skipped there", async () => {
    const h = harness();
    const result = await runFlowInProject({
      ...h.options,
      notStarted: { [WORKS]: MESSAGE },
      flow: chain([
        { id: "g", kind: "group", ref: { group: "cross" } },
        { id: "a", kind: "test", ref: { testId: WORKS } },
      ]),
    });
    assert.equal(inRun(result, "firefox").nodes.a!.error, MESSAGE);
    assert.deepEqual(inRun(result, "chrome").nodes.a, {
      status: "skipped",
      note: "not run in chrome",
      durationMs: inRun(result, "chrome").nodes.a!.durationMs,
    });
  });

  it("an id that no node runs is ignored", async () => {
    const h = harness();
    const result = await runFlowInProject({
      ...h.options,
      notStarted: { "nowhere.spec.ts::gone": MESSAGE, [CART]: MESSAGE },
      flow: chain([{ id: "a", kind: "test", ref: { testId: WORKS } }]),
    });
    assert.equal(result.status, "passed");
    assert.equal(h.calls.length, 1);
    assert.equal(inRun(result).nodes.a!.status, "passed");
  });

  it("without the option every node runs as before", async () => {
    const h = harness();
    const result = await runFlowInProject({
      ...h.options,
      flow: chain([
        { id: "a", kind: "test", ref: { testId: WORKS } },
        { id: "g", kind: "group", ref: { group: "checkout" } },
      ]),
    });
    assert.equal(result.status, "passed");
    assert.equal(h.calls.length, 2);
    assert.ok(inRun(result).nodes.a!.durationMs !== undefined);
  });
});
