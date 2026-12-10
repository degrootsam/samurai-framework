import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FLOW_VERSION, readFlowFile } from "./schema.js";

const base = { id: "f", name: "f", nodes: [], edges: [] };

describe("readFlowFile", () => {
  test("a missing version is read as the current one", () => {
    const flow = readFlowFile(base);
    assert.equal(flow.version, FLOW_VERSION);
    assert.equal(flow.id, "f");
  });
  test("the current version passes through", () => {
    assert.deepEqual(readFlowFile({ ...base, version: FLOW_VERSION }), {
      ...base,
      version: FLOW_VERSION,
    });
  });
  test("a newer version is refused", () => {
    assert.throws(() => readFlowFile({ ...base, version: FLOW_VERSION + 1 }), {
      message:
        "This flow was saved by a newer SAMURAI. Update @revektory/samurai-framework.",
    });
  });
  test("a bad version is refused", () => {
    for (const version of ["1", 0, 1.5, null]) {
      assert.throws(() => readFlowFile({ ...base, version }), /version/);
    }
  });
  test("something that is not an object is refused", () => {
    for (const raw of [null, undefined, "flow", 3, []]) {
      assert.throws(() => readFlowFile(raw), {
        message: "A flow file must be a JSON object.",
      });
    }
  });
  test("nodes and edges must be arrays", () => {
    assert.throws(() => readFlowFile({ id: "f", name: "f", edges: [] }), {
      message: "A flow file needs a nodes array.",
    });
    assert.throws(() => readFlowFile({ ...base, nodes: {} }), {
      message: "A flow file needs a nodes array.",
    });
    assert.throws(() => readFlowFile({ id: "f", name: "f", nodes: [] }), {
      message: "A flow file needs an edges array.",
    });
  });
});

describe("readFlowFile: dropped fields", () => {
  test("an old file's node outputs are read without them", () => {
    const node = {
      id: "t",
      kind: "test",
      onFailure: "stop",
      position: { x: 0, y: 0 },
      outputs: [{ name: "orderId" }],
    };
    const flow = readFlowFile({ ...base, nodes: [node] });
    assert.equal("outputs" in flow.nodes[0]!, false);
    assert.equal(flow.nodes[0]!.id, "t");
  });
  test("a node's input entries that aren't an expression or use-the-default are dropped", () => {
    const node = (inputs: unknown) => ({
      id: "t",
      kind: "test",
      onFailure: "stop",
      position: { x: 0, y: 0 },
      inputs,
    });
    const flow = readFlowFile({
      ...base,
      nodes: [
        node({
          a: "oops",
          b: { expression: 1 },
          c: { useDefault: false },
          d: null,
          e: { expression: "nodes.a.o" },
          f: { useDefault: true },
        }),
        node("oops"),
        node(["x"]),
      ],
    });
    assert.deepEqual(flow.nodes[0]!.inputs, {
      e: { expression: "nodes.a.o" },
      f: { useDefault: true },
    });
    assert.equal("inputs" in flow.nodes[1]!, false);
    assert.equal("inputs" in flow.nodes[2]!, false);
  });
});
