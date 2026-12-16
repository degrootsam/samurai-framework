import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit } from "./edit.js";
import { stepToSource } from "./emit.js";
import type { LocatorSpec, Step } from "./model.js";
import { parseSpec } from "./parse.js";
import { planSteps } from "./plan.js";

const field: LocatorSpec = {
  chain: [{ method: "getByLabel", text: "Order" }],
  fallbacks: [],
};
const heading: LocatorSpec = {
  chain: [{ method: "getByRole", role: "heading" }],
  fallbacks: [],
};

const spec = (params: string, ...lines: string[]) =>
  `import { expect, test } from "samurai";\n\ntest("t", async (${params}) => {\n${lines.map((l) => `  ${l}\n`).join("")}});\n`;

const stepsOf = (source: string) =>
  parseSpec(source)[0]!.steps.map(({ step }) => step);

const SAMPLES: [Step, string][] = [
  [
    {
      kind: "goto",
      url: { parts: ["/orders/", { fixture: "order", path: "id" }] },
    },
    "await page.goto(`/orders/${order.id}`);",
  ],
  [
    {
      kind: "goto",
      url: {
        parts: [
          "/find?city=",
          { fixture: "order", path: "address.city" },
          "&as=",
          { env: "user" },
        ],
      },
    },
    "await page.goto(`/find?city=${order.address.city}&as=${env.user}`);",
  ],
  [
    {
      kind: "fill",
      locator: field,
      value: { kind: "fixture", fixture: "order", path: "id" },
    },
    'await page.getByLabel("Order").fill(order.id);',
  ],
  [
    {
      kind: "expect",
      locator: heading,
      not: false,
      expectation: {
        matcher: "toHaveText",
        expected: { fixture: "order", path: "id" },
      },
    },
    'await expect(page.getByRole("heading")).toHaveText(order.id);',
  ],
  [
    {
      kind: "expect",
      locator: field,
      not: false,
      expectation: {
        matcher: "toHaveAttribute",
        name: "data-id",
        expected: { fixture: "order", path: "id" },
      },
    },
    'await expect(page.getByLabel("Order")).toHaveAttribute("data-id", order.id);',
  ],
  [
    {
      kind: "expectPage",
      not: false,
      expectation: {
        matcher: "toHaveTitle",
        expected: { fixture: "order", path: "title" },
      },
    },
    "await expect(page).toHaveTitle(order.title);",
  ],
];

describe("steps that read a fixture's output", () => {
  for (const [step, source] of SAMPLES)
    it(`writes and reads ${source}`, () => {
      assert.equal(stepToSource(step), source);
      const text = spec("{ page, order, env }", source);
      assert.deepEqual(stepsOf(text), [step]);
    });

  it("reads a secret output like any other: the codec never sees its value", () => {
    const step: Step = {
      kind: "fill",
      locator: field,
      value: { kind: "fixture", fixture: "order", path: "token" },
    };
    const source = 'await page.getByLabel("Order").fill(order.token);';
    assert.equal(stepToSource(step), source);
    assert.deepEqual(stepsOf(spec("{ page, order }", source)), [step]);
  });

  it("reads a reference only on a fixture the callback destructures", () => {
    const line = 'await page.getByLabel("Order").fill(order.id);';
    for (const params of ["{ page }", "{ page, order: o }", "args"])
      assert.equal(stepsOf(spec(params, line))[0]!.kind, "custom", params);
  });

  it("never reads a built-in fixture or a stored variable as a fixture", () => {
    for (const line of [
      'await page.getByLabel("Order").fill(request.id);',
      "await page.goto(`/x/${context.id}`);",
      "await expect(page).toHaveTitle(testInfo.title);",
    ])
      assert.equal(
        stepsOf(spec("{ page, request, context, testInfo }", line))[0]!.kind,
        "custom",
        line,
      );
  });

  it("keeps optional chains, calls and element access as custom code", () => {
    for (const line of [
      'await page.getByLabel("Order").fill(order?.id);',
      'await page.getByLabel("Order").fill(order.id());',
      'await page.getByLabel("Order").fill(order["id"]);',
      'await page.getByLabel("Order").fill(order);',
      "await page.goto(`/x/${order[0]}`);",
    ])
      assert.equal(
        stepsOf(spec("{ page, order }", line))[0]!.kind,
        "custom",
        line,
      );
  });

  it("reads a fixture's output inside a browser block and a test.step", () => {
    const source = spec(
      "{ page, order, browserName }",
      'if (browserName === "chrome") {',
      '  await page.getByLabel("Order").fill(order.id);',
      "}",
      'await test.step("Open", async () => {',
      "  await page.goto(`/orders/${order.id}`);",
      "});",
    );
    assert.deepEqual(stepsOf(source)[0], {
      ...SAMPLES[2]![0],
      browsers: ["chrome"],
    });
    const plan = planSteps(source, "t")!;
    assert.deepEqual(plan.steps[1]!.step, SAMPLES[0]![0]);
  });
});

describe("applyEdit with a fixture's output", () => {
  it("adds the fixture to the callback's destructuring", () => {
    const step = SAMPLES[2]![0];
    assert.equal(
      applyEdit(spec("{ page }"), { op: "insert", test: 0, index: 0, step }),
      spec("{ page, order }", stepToSource(step)),
    );
    assert.equal(
      applyEdit(spec(""), { op: "insert", test: 0, index: 0, step }),
      spec("{ order }", stepToSource(step)),
    );
  });

  it("adds a fixture once, and keeps one the test already has", () => {
    const step = SAMPLES[1]![0];
    assert.equal(
      applyEdit(spec("{ page }"), { op: "insert", test: 0, index: 0, step }),
      spec("{ page, env, order }", stepToSource(step)),
    );
    const has = spec("{ page, order, env }");
    assert.equal(
      applyEdit(has, { op: "insert", test: 0, index: 0, step }),
      spec("{ page, order, env }", stepToSource(step)),
    );
  });

  it("round-trips the edited spec byte for byte", () => {
    const source = spec(
      "{ page, order }",
      "// open the order",
      "await page.goto(`/orders/${order.id}`);",
      'await page.getByLabel("Order").fill(order.id);',
    );
    const parsed = parseSpec(source)[0]!;
    const replaced = applyEdit(source, {
      op: "replace",
      test: 0,
      index: 1,
      step: parsed.steps[1]!.step,
    });
    assert.equal(replaced, source);
  });

  it("refuses a reference the statement could not read back", () => {
    const value = (fixture: string, path: string): Step => ({
      kind: "fill",
      locator: field,
      value: { kind: "fixture", fixture, path },
    });
    const stored = spec("{ page }", "const order = await page.url();");
    for (const [source, step, message] of [
      [spec("{ page }"), value("page", "url"), /built-in fixture/],
      [spec("{ page }"), value("order", "a-b"), /not a fixture output/],
      [spec("{ page }"), value("order", ""), /not a fixture output/],
      [stored, value("order", "id"), /stored variable/],
      [spec("args"), value("order", "id"), /can’t take fixture/],
    ] as const)
      assert.throws(
        () => applyEdit(source, { op: "insert", test: 0, index: 0, step }),
        message,
      );
  });
});
