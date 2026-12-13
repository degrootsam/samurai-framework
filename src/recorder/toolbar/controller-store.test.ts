import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Inspection } from "./types.js";
import {
  CANDIDATES,
  COUNT_CALL,
  INFO,
  LOCATOR,
  TARGET,
  lastOf,
  msg,
  pick,
  setup,
} from "./controller-fixture.js";

const store = (id: number, fields: Record<string, unknown>) =>
  msg({
    action: "store",
    id,
    target: TARGET,
    candidates: CANDIDATES,
    from: "text",
    name: "total",
    ...fields,
  } as never);

describe("ToolbarController store a value", () => {
  it("turns store into a store observation for the picked element", async () => {
    const { controller, replies, observed } = setup();
    await controller.handle(pick(50));
    await controller.handle(store(50, { pattern: "(\\d+[.,]\\d+)" }));
    assert.deepEqual(observed, [
      {
        type: "store",
        name: "total",
        source: { from: "text", locator: LOCATOR },
        pattern: { source: "(\\d+[.,]\\d+)", flags: "" },
      },
    ]);
    assert.deepEqual(lastOf(replies), { id: 50, result: { ok: true } });
  });

  it("reads an attribute of the element, or the page's URL without a locator", async () => {
    const first = setup();
    await first.controller.handle(pick(51));
    await first.controller.handle(
      store(51, {
        from: "attribute",
        attribute: "data-order-id",
        name: "orderId",
      }),
    );
    assert.deepEqual(first.observed, [
      {
        type: "store",
        name: "orderId",
        source: {
          from: "attribute",
          locator: LOCATOR,
          attribute: "data-order-id",
        },
      },
    ]);
    const second = setup();
    await second.controller.handle(pick(52));
    await second.controller.handle(store(52, { from: "url", name: " here " }));
    assert.deepEqual(second.observed, [
      { type: "store", name: "here", source: { from: "url" } },
    ]);
  });

  it("refuses a name a stored value can't take, on the name field", async () => {
    for (const [name, error] of [
      ["order total", "Use letters, digits and _, starting with a letter"],
      ["1st", "Use letters, digits and _, starting with a letter"],
      ["page", "“page” is already used by the test"],
    ]) {
      const { controller, replies, observed } = setup();
      await controller.handle(pick(53));
      await controller.handle(store(53, { name }));
      assert.deepEqual(lastOf(replies), {
        id: 53,
        result: { ok: false, error, field: "name" },
      });
      assert.deepEqual(observed, []);
    }
  });

  it("refuses a pattern that isn't valid, and an element that wasn't picked", async () => {
    const { controller, replies } = setup();
    await controller.handle(pick(54));
    await controller.handle(store(54, { pattern: "(" }));
    assert.deepEqual(lastOf(replies), {
      id: 54,
      result: { ok: false, error: "Not a valid pattern" },
    });
    await controller.handle(store(99, {}));
    assert.deepEqual(lastOf(replies), {
      id: 99,
      result: { ok: false, error: "Pick the element again" },
    });
  });

  it("reports what it stored: the pick's text through the pattern, or what the panel read", async () => {
    const stored: [string, string][] = [];
    const { controller } = setup(
      {},
      {
        inspect: async (): Promise<Inspection> => ({
          info: {
            ...INFO,
            text: "€ 59,90 incl. VAT",
            outputText: "€ 59,90 incl. VAT",
          },
          counts: [COUNT_CALL],
        }),
        stored: (name, value) => stored.push([name, value]),
      },
    );
    await controller.handle(pick(60));
    await controller.handle(store(60, { pattern: "(\\d+[.,]\\d+)" }));
    await controller.handle(pick(61));
    await controller.handle(
      store(61, { from: "url", name: "here", read: "http://localhost/a" }),
    );
    assert.deepEqual(stored, [
      ["total", "59,90"],
      ["here", "http://localhost/a"],
    ]);
  });
});
