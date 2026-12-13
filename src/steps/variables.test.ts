import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit } from "./edit.js";
import { stepToSource } from "./emit.js";
import type { LocatorSpec, Step } from "./model.js";
import { parseSpec } from "./parse.js";
import {
  renameVariable,
  variableProblems,
  variablesUsed,
} from "./variables.js";

const total: LocatorSpec = {
  chain: [{ method: "getByTestId", testId: "total" }],
  fallbacks: [],
};

const spec = (...lines: string[]) =>
  `import { expect, test } from "samurai";\n\ntest("t", async ({ page }) => {\n${lines.map((l) => `  ${l}\n`).join("")}});\n`;

const stepsOf = (source: string) =>
  parseSpec(source)[0]!.steps.map(({ step }) => step);

const SAMPLES: [Step, string][] = [
  [
    { kind: "store", name: "sum", source: { from: "text", locator: total } },
    'const sum = (await page.getByTestId("total").innerText()) ?? "";',
  ],
  [
    { kind: "store", name: "sum", source: { from: "value", locator: total } },
    'const sum = (await page.getByTestId("total").inputValue()) ?? "";',
  ],
  [
    {
      kind: "store",
      name: "link",
      source: { from: "attribute", locator: total, attribute: "href" },
    },
    'const link = (await page.getByTestId("total").getAttribute("href")) ?? "";',
  ],
  [
    { kind: "store", name: "here", source: { from: "url" } },
    "const here = await page.url();",
  ],
  [
    { kind: "store", name: "heading", source: { from: "title" } },
    "const heading = await page.title();",
  ],
];

describe("store steps", () => {
  for (const [step, source] of SAMPLES) {
    it(`writes and reads ${source}`, () => {
      assert.equal(stepToSource(step), source);
      assert.deepEqual(stepsOf(spec(source)), [step]);
    });
  }

  it('reads an element\'s read without the ?? ""', () => {
    assert.deepEqual(
      stepsOf(spec('const sum = await page.getByTestId("total").innerText();')),
      [SAMPLES[0]![0]],
    );
  });

  it("keeps any other declaration as custom code", () => {
    for (const line of [
      'let sum = await page.getByTestId("total").innerText();',
      'const sum = await page.getByTestId("total").textContent();',
      "const a = await page.url(), b = await page.url();",
      "const sum: string = await page.url();",
      "const { x } = await page.url();",
      'const sum = (await page.getByTestId("total").innerText()) ?? "none";',
      "const sum = page.url();",
    ])
      assert.equal(stepsOf(spec(line))[0]!.kind, "custom", line);
  });
});

describe("steps that use a variable", () => {
  it("reads a variable in a fill and in text checks", () => {
    const steps = stepsOf(
      spec(
        'const sum = (await page.getByTestId("total").innerText()) ?? "";',
        'await page.getByTestId("copy").fill(sum);',
        'await expect(page.getByTestId("total")).toHaveText(sum);',
        'await expect(page.getByTestId("total")).toHaveAttribute("title", sum);',
        "await expect(page).toHaveURL(sum);",
      ),
    );
    assert.deepEqual(
      steps.map((step) => step.kind),
      ["store", "fill", "expect", "expect", "expectPage"],
    );
    assert.deepEqual(steps.slice(1).map(variablesUsed), [
      ["sum"],
      ["sum"],
      ["sum"],
      ["sum"],
    ]);
  });

  it("writes back what it read", () => {
    const source = spec(
      "const here = await page.url();",
      'await page.getByTestId("copy").fill(here);',
      'await expect(page.getByTestId("total")).toContainText(here, { output: "x" });',
      "await expect(page).not.toHaveTitle(here);",
    );
    const written = stepsOf(source).map(stepToSource);
    assert.deepEqual(
      written,
      source
        .split("\n")
        .slice(3, 7)
        .map((l) => l.trim()),
    );
  });

  it("finds a variable stored after its use, so a moved step still reads", () => {
    const steps = stepsOf(
      spec(
        'await page.getByTestId("copy").fill(sum);',
        "const sum = await page.url();",
      ),
    );
    assert.equal(steps[0]!.kind, "fill");
    assert.deepEqual(variableProblems(steps), [
      { step: 0, kind: "not-stored", name: "sum" },
    ]);
  });

  it("keeps a name no step of the test stores as custom code", () => {
    const source = `const BASE = "x";\n${spec('await page.getByTestId("copy").fill(BASE);', "await expect(page).toHaveURL(BASE);")}`;
    assert.deepEqual(
      stepsOf(source).map((step) => step.kind),
      ["custom", "custom"],
    );
  });

  it("reports a name stored twice", () => {
    const steps = stepsOf(
      spec("const a = await page.url();", "const a = await page.title();"),
    );
    assert.deepEqual(variableProblems(steps), [
      { step: 1, kind: "stored-twice", name: "a" },
    ]);
  });

  it("renames a variable where it is stored and read", () => {
    const steps = stepsOf(
      spec(
        "const a = await page.url();",
        'await page.getByTestId("copy").fill(a);',
        "await expect(page).toHaveURL(a);",
        'await page.getByTestId("copy").fill("a");',
      ),
    );
    assert.deepEqual(
      steps.map((step) => stepToSource(renameVariable(step, "a", "b"))),
      [
        "const b = await page.url();",
        'await page.getByTestId("copy").fill(b);',
        "await expect(page).toHaveURL(b);",
        'await page.getByTestId("copy").fill("a");',
      ],
    );
  });
});

describe("editing steps with variables", () => {
  const base = spec("const sum = await page.url();");

  it("inserts a step that reads a stored variable", () => {
    const next = applyEdit(base, {
      op: "insert",
      test: 0,
      index: 1,
      step: {
        kind: "fill",
        locator: total,
        value: { kind: "variable", name: "sum" },
      },
    });
    assert.ok(next.includes('await page.getByTestId("total").fill(sum);'));
    assert.ok(next.includes("async ({ page }) =>"));
    assert.equal(stepsOf(next)[1]!.kind, "fill");
  });

  it("refuses a step that reads a variable no step stores", () => {
    assert.throws(
      () =>
        applyEdit(base, {
          op: "insert",
          test: 0,
          index: 1,
          step: {
            kind: "fill",
            locator: total,
            value: { kind: "variable", name: "nope" },
          },
        }),
      /no step stores variable "nope"/,
    );
  });

  it("refuses a name that isn’t free", () => {
    for (const name of ["page", "1st", "my var", "const"])
      assert.throws(
        () =>
          applyEdit(base, {
            op: "insert",
            test: 0,
            index: 0,
            step: { kind: "store", name, source: { from: "url" } },
          }),
        /can’t be the name of a variable/,
        name,
      );
  });
});

describe("patterns and URLs", () => {
  const PATTERNED: [Step, string][] = [
    [
      {
        kind: "store",
        name: "amount",
        source: { from: "text", locator: total },
        pattern: { source: "(\\d+,\\d+)", flags: "" },
      },
      'const amount = (await page.getByTestId("total").innerText())?.match(/(\\d+,\\d+)/)?.[1] ?? "";',
    ],
    [
      {
        kind: "store",
        name: "amount",
        source: { from: "text", locator: total },
        pattern: { source: "\\d+", flags: "i" },
      },
      'const amount = (await page.getByTestId("total").innerText())?.match(/\\d+/i)?.[0] ?? "";',
    ],
    [
      {
        kind: "store",
        name: "orderId",
        source: { from: "url" },
        pattern: { source: "orders\\/(\\d+)", flags: "" },
      },
      'const orderId = (await page.url())?.match(/orders\\/(\\d+)/)?.[1] ?? "";',
    ],
  ];
  for (const [step, source] of PATTERNED)
    it(`writes and reads ${source}`, () => {
      assert.equal(stepToSource(step), source);
      assert.deepEqual(stepsOf(spec(source)), [step]);
    });

  it("keeps a pattern whose index isn't the group it keeps as custom code", () => {
    for (const line of [
      'const a = (await page.url())?.match(/(\\d+)/)?.[0] ?? "";',
      'const a = (await page.url())?.match(/\\d+/)?.[1] ?? "";',
      "const a = (await page.url())?.match(/(\\d+)/)?.[1];",
    ])
      assert.equal(stepsOf(spec(line))[0]!.kind, "custom", line);
  });

  it("reads and writes a URL with stored values in it", () => {
    const line = "await page.goto(`/orders/${id}?from=${here}`);";
    const steps = stepsOf(
      spec(
        "const id = await page.title();",
        "const here = await page.url();",
        line,
      ),
    );
    assert.deepEqual(steps[2], {
      kind: "goto",
      url: {
        parts: ["/orders/", { variable: "id" }, "?from=", { variable: "here" }],
      },
    });
    assert.equal(stepToSource(steps[2]!), line);
    assert.deepEqual(variablesUsed(steps[2]!), ["id", "here"]);
    assert.equal(
      stepToSource(renameVariable(steps[2]!, "id", "orderId")),
      "await page.goto(`/orders/${orderId}?from=${here}`);",
    );
  });

  it("escapes a URL's text in a template", () => {
    const step: Step = {
      kind: "goto",
      url: { parts: ["/a`b\\${x}", { variable: "id" }] },
    };
    const source = stepToSource(step);
    assert.equal(source, "await page.goto(`/a\\`b\\\\\\${x}${id}`);");
    assert.deepEqual(
      stepsOf(spec("const id = await page.url();", source))[1],
      step,
    );
  });

  it("reads an environment variable in a URL, and adds env to the test's fixtures", () => {
    const line = "await page.goto(`/orders/${id}?as=${env.customerEmail}`);";
    const steps = stepsOf(spec("const id = await page.url();", line));
    assert.deepEqual(steps[1], {
      kind: "goto",
      url: {
        parts: [
          "/orders/",
          { variable: "id" },
          "?as=",
          { env: "customerEmail" },
        ],
      },
    });
    assert.equal(stepToSource(steps[1]!), line);
    const next = applyEdit(spec("const id = await page.url();"), {
      op: "insert",
      test: 0,
      index: 1,
      step: steps[1]!,
    });
    assert.ok(next.includes("async ({ page, env }) =>"), next);
  });

  it("keeps a URL with anything else in it as custom code", () => {
    for (const line of [
      "await page.goto(`/orders/${secrets.X}`);",
      "await page.goto(`/orders/${BASE}`);",
      'await page.goto(`/orders/${env["A"]}`);',
    ])
      assert.equal(stepsOf(spec(line))[0]!.kind, "custom", line);
  });
});
