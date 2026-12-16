import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LocatorSpec, Step } from "../steps/model.js";
import type { RecorderEvent } from "./normalise.js";
import {
  withOutputReferences,
  type SetUpOutputs,
} from "./output-references.js";

const field: LocatorSpec = {
  chain: [{ method: "getByLabel", text: "Order" }],
  fallbacks: [],
};

const OUTPUTS: SetUpOutputs = {
  customer: { email: "sam@example.test", id: 4812 },
  order: { id: 4812, total: 59.9, code: "A" },
};

const insert = (step: Step): RecorderEvent => ({
  op: "insert",
  index: 0,
  step,
});
const fill = (value: string): Step => ({
  kind: "fill",
  locator: field,
  value: { kind: "literal", value },
});
const goto = (url: string): Step => ({ kind: "goto", url });
const stepOf = (step: Step, outputs: SetUpOutputs | undefined = OUTPUTS) => {
  const event = withOutputReferences(insert(step), outputs);
  return event.op === "remove" ? undefined : event.step;
};

describe("withOutputReferences", () => {
  it("writes a typed value that equals an output as the output", () => {
    assert.deepEqual(stepOf(fill("sam@example.test")), {
      ...fill(""),
      value: { kind: "fixture", fixture: "customer", path: "email" },
    });
    assert.deepEqual(stepOf(fill("59.9")), {
      ...fill(""),
      value: { kind: "fixture", fixture: "order", path: "total" },
    });
  });

  it("takes the fixture set up first when two outputs have the same value", () => {
    assert.deepEqual(stepOf(fill("4812")), {
      ...fill(""),
      value: { kind: "fixture", fixture: "customer", path: "id" },
    });
  });

  it("leaves a value that only contains an output, a short one and an empty one", () => {
    for (const value of ["order 4812", "A", "", "48120"])
      assert.deepEqual(stepOf(fill(value)), fill(value), value);
  });

  it("writes a path segment or a query value that equals an output into a template", () => {
    const only = { order: { id: 4812 } };
    assert.deepEqual(stepOf(goto("/orders/4812"), only), {
      kind: "goto",
      url: { parts: ["/orders/", { fixture: "order", path: "id" }] },
    });
    assert.deepEqual(
      stepOf(goto("http://shop.test/orders/4812/edit?id=4812&x=1"), only),
      {
        kind: "goto",
        url: {
          parts: [
            "http://shop.test/orders/",
            { fixture: "order", path: "id" },
            "/edit?id=",
            { fixture: "order", path: "id" },
            "&x=1",
          ],
        },
      },
    );
  });

  it("leaves the host, a query name, the hash and a part of a segment alone", () => {
    const outputs = {
      shop: { host: "4812.test", name: "q4812" },
      order: { id: 4812 },
    };
    for (const url of [
      "http://4812.test/",
      "/orders?4812=x",
      "/orders#4812",
      "/orders/48123",
      "/orders/a4812",
    ])
      assert.deepEqual(stepOf(goto(url), outputs), goto(url), url);
  });

  it("writes a checked text that equals an output as the output", () => {
    const check = (
      matcher: "toHaveText" | "toContainText" | "toHaveValue",
      expected: string,
    ): Step => ({
      kind: "expect",
      locator: field,
      not: false,
      expectation: { matcher, expected },
    });
    assert.deepEqual(stepOf(check("toHaveText", "4812")), {
      ...check("toHaveText", ""),
      expectation: {
        matcher: "toHaveText",
        expected: { fixture: "customer", path: "id" },
      },
    });
    assert.deepEqual(
      stepOf(check("toContainText", "Order 4812")),
      check("toContainText", "Order 4812"),
    );
    assert.deepEqual(
      stepOf(check("toHaveValue", "4812")),
      check("toHaveValue", "4812"),
    );
  });

  it("changes nothing without outputs, for a remove, or for a name that can't be read", () => {
    const typed = insert(fill("4812"));
    assert.equal(withOutputReferences(typed, undefined), typed);
    assert.deepEqual(stepOf(fill("4812"), {}), fill("4812"));
    const remove: RecorderEvent = { op: "remove", index: 0 };
    assert.equal(withOutputReferences(remove, OUTPUTS), remove);
    assert.deepEqual(
      stepOf(fill("4812"), {
        "my-order": { id: 4812 },
        page: { id: 4812 },
        order: { "order-id": 4812 },
      }),
      fill("4812"),
    );
  });
});
