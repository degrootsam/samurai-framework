import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fixtureUses } from "./fixture-uses.js";
import { test as samurai } from "./registry.js";

const make = async ({}: any, use: (value: unknown) => Promise<void>) => use(1);
const shop = samurai.extend<any>({
  order: make,
  customer: make,
  audit: [make, { auto: true }],
  cart: make,
  coupon: make,
});

const HEAD = `import { describe, test } from "samurai";\n`;

/** A project with `specs` (file to text below tests/) and `flows` (id to nodes) */
function project(
  specs: Record<string, string>,
  flows: Record<string, object[]>,
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fixture-uses-"));
  for (const [file, text] of Object.entries(specs)) {
    mkdirSync(path.dirname(path.join(dir, "tests", file)), { recursive: true });
    writeFileSync(path.join(dir, "tests", file), HEAD + text);
  }
  mkdirSync(path.join(dir, "flows"));
  for (const [id, nodes] of Object.entries(flows))
    writeFileSync(
      path.join(dir, "flows", `${id}.flow.json`),
      JSON.stringify({ name: id, nodes, edges: [] }),
    );
  writeFileSync(path.join(dir, "flows", "broken.flow.json"), "{");
  mkdirSync(path.join(dir, "fixtures"));
  writeFileSync(
    path.join(dir, "fixtures", "down.fixture.json"),
    JSON.stringify({ kind: "network", name: "down" }),
  );
  return dir;
}

const node = (id: string, ref: object) => ({
  id,
  kind: "testId" in ref ? "test" : "group",
  ref,
  onFailure: "stop",
  position: { x: 0, y: 0 },
});

describe("fixtureUses", () => {
  it("counts tests by their use, their parameter and their groups, groups by their use, and flows by their tests", async () => {
    const dir = project(
      {
        "checkout/pay.spec.ts": `
test("attaches", { use: { fixtures: { order: true } } }, async ({ page }) => {});
describe("cart", () => {
  test("destructures", async ({ order, customer }) => {});
  test("turns it off", { use: { fixtures: { customer: false } } }, async ({ page }) => {});
});
`,
        "home.spec.ts": `test("plain", async ({ page }) => {});\n`,
      },
      {
        orders: [node("a", { testId: "checkout/pay.spec.ts::attaches" })],
        shopping: [node("b", { group: "Checkout" })],
        home: [node("c", { testId: "home.spec.ts::plain" })],
      },
    );
    const uses = await fixtureUses({
      projectDir: dir,
      config: {
        srcDir: "./tests",
        fixtures: [shop],
        use: { fixtures: { cart: true } },
        groups: [
          {
            name: "Checkout",
            src: "./tests/checkout",
            use: { fixtures: { customer: true } },
          },
          { name: "All", use: { fixtures: { coupon: false } } },
        ],
      } as never,
    });
    assert.deepEqual(Object.keys(uses), [
      "order",
      "customer",
      "audit",
      "cart",
      "coupon",
      "down",
    ]);
    const file = path.join(dir, "tests", "checkout/pay.spec.ts");
    assert.deepEqual(uses.order, {
      tests: [
        { id: "checkout/pay.spec.ts::attaches", file, name: "attaches" },
        {
          id: "checkout/pay.spec.ts::cart > destructures",
          file,
          name: "cart > destructures",
        },
      ],
      groups: [],
      flows: ["orders", "shopping"],
      auto: false,
    });
    assert.deepEqual(
      uses.customer!.tests.map((test) => test.name),
      ["attaches", "cart > destructures"],
    );
    assert.deepEqual(uses.customer!.groups, ["Checkout"]);
    assert.deepEqual(uses.customer!.flows, ["orders", "shopping"]);
    assert.equal(uses.audit!.auto, true);
    assert.equal(uses.cart!.auto, true);
    assert.deepEqual(uses.coupon, {
      tests: [],
      groups: [],
      flows: [],
      auto: false,
    });
    assert.deepEqual(uses.down, uses.coupon);
  });
});
