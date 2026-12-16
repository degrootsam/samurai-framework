import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { removeFixture, renameFixture } from "./fixture-rename.js";
import { parseSpec } from "./parse.js";

const HEAD = `import { expect, test } from "samurai";\n\n`;

describe("renameFixture", () => {
  it("renames use.fixtures, the options key, the parameter and every output reference", () => {
    const source = `${HEAD}test("pays", { use: { fixtures: { order: true, audit: false }, orderOptions: { items: 2 } } }, async ({ page, order }) => {
  await page.goto(\`/orders/\${order.id}\`);
  await page.getByLabel("Order").fill(order.id);
  await expect(page.getByRole("heading")).toHaveText(order.address.city);
  // the order stays a word in comments and "order" in strings
  await page.getByLabel("order").fill("order");
});
`;
    const renamed = renameFixture(source, "order", "invoice");
    assert.equal(
      renamed,
      `${HEAD}test("pays", { use: { fixtures: { invoice: true, audit: false }, invoiceOptions: { items: 2 } } }, async ({ page, invoice }) => {
  await page.goto(\`/orders/\${invoice.id}\`);
  await page.getByLabel("Order").fill(invoice.id);
  await expect(page.getByRole("heading")).toHaveText(invoice.address.city);
  // the order stays a word in comments and "order" in strings
  await page.getByLabel("order").fill("order");
});
`,
    );
    const [test] = parseSpec(renamed);
    assert.deepEqual(test!.use?.fixtures, { invoice: true, audit: false });
    assert.deepEqual(test!.fixtures?.names, ["page", "invoice"]);
  });

  it("renames in test.use() calls and in every test of the file, and leaves other names alone", () => {
    const source = `${HEAD}test.use({ fixtures: { order: true }, orderOptions: { paid: true } });
test.describe("shop", () => {
  test("one", async ({ order, orders }) => { await orders.list(order.id); });
  test("two", async ({ page }) => { const x = { order: 1 }; await page.goto("/" + x.order); });
});
`;
    assert.equal(
      renameFixture(source, "order", "invoice"),
      `${HEAD}test.use({ fixtures: { invoice: true }, invoiceOptions: { paid: true } });
test.describe("shop", () => {
  test("one", async ({ invoice, orders }) => { await orders.list(invoice.id); });
  test("two", async ({ page }) => { const x = { order: 1 }; await page.goto("/" + x.order); });
});
`,
    );
  });

  it("keeps an alias and writes a shorthand property out", () => {
    const source = `${HEAD}test("a", async ({ order: o }) => { await o.pay(); });
test("b", async ({ order }) => { await send({ order }); });
`;
    assert.equal(
      renameFixture(source, "order", "invoice"),
      `${HEAD}test("a", async ({ invoice: o }) => { await o.pay(); });
test("b", async ({ invoice }) => { await send({ order: invoice }); });
`,
    );
  });

  it("returns the source unchanged when nothing uses the fixture", () => {
    const source = `${HEAD}test("a", async ({ page }) => { await page.goto("/"); });\n`;
    assert.equal(renameFixture(source, "order", "invoice"), source);
  });

  it("refuses a test the codec cannot read that uses the fixture, naming it", () => {
    assert.throws(
      () =>
        renameFixture(
          `${HEAD}test(title, async ({ order }) => {});\n`,
          "order",
          "invoice",
        ),
      /^Error: renameFixture\(\): the test on line 3 can't be read/,
    );
    assert.throws(
      () =>
        renameFixture(
          `${HEAD}test("reads", async (fixtures) => { await fixtures.order.pay(); });\n`,
          "order",
          "invoice",
        ),
      /^Error: renameFixture\(\): test "reads" can't be read/,
    );
    assert.throws(
      () =>
        renameFixture(
          `${HEAD}test("shadows", async ({ order }) => { const order2 = 1; { const order = 2; } });\n`,
          "order",
          "invoice",
        ),
      /test "shadows" declares a name "order" of its own/,
    );
  });

  it("checks the names", () => {
    assert.throws(
      () => renameFixture(HEAD, "order", "Invoice"),
      /^Error: renameFixture\(\): fixture name "Invoice" must match/,
    );
    assert.throws(
      () => renameFixture(HEAD, "my-order", "invoice"),
      /^Error: renameFixture\(\): fixture name "my-order" must match/,
    );
  });
});

describe("removeFixture", () => {
  it("takes the fixture and its options out of every test, and leaves the rest", () => {
    const source = `${HEAD}test("a", { use: { fixtures: { order: true, audit: false }, orderOptions: { items: 2 } } }, async ({ order }) => {
  await order.pay(order.id);
});
test("b", { inputs: { q: "x" }, use: { fixtures: { order: false } } }, async ({ page }) => {});
test("c", { use: { orderOptions: { items: 1 }, permissions: ["geolocation"] } }, async ({ page }) => {});
test("d", { use: { fixtures: { order: true } } }, async ({ page }) => {});
`;
    assert.equal(
      removeFixture(source, "order"),
      `${HEAD}test("a", { use: { fixtures: { audit: false } } }, async ({ order }) => {
  await order.pay(order.id);
});
test("b", { inputs: { q: "x" } }, async ({ page }) => {});
test("c", { use: { permissions: ["geolocation"] } }, async ({ page }) => {});
test("d", async ({ page }) => {});
`,
    );
  });

  it("takes it out of test.use() calls too", () => {
    const source = `${HEAD}test.use({ fixtures: { order: true }, orderOptions: { paid: true }, locale: "nl" });
test.describe("x", () => {
  test.use({ fixtures: { order: true } });
  test("a", async ({ page }) => {});
});
`;
    assert.equal(
      removeFixture(source, "order"),
      `${HEAD}test.use({ locale: "nl" });
test.describe("x", () => {
  test.use({});
  test("a", async ({ page }) => {});
});
`,
    );
  });

  it("returns the source unchanged when nothing names it, and checks the name", () => {
    const source = `${HEAD}test("a", { use: { fixtures: { audit: true } } }, async ({ page }) => {});\n`;
    assert.equal(removeFixture(source, "order"), source);
    assert.throws(
      () => removeFixture(source, "Order"),
      /^Error: removeFixture\(\): fixture name "Order" must match/,
    );
  });
});
