import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stepsOf, wrap } from "../testing/spec-source.js";
import type { SupportedBrowser } from "../types/browser.js";
import { applyEdit } from "./edit.js";
import { stepToSource } from "./emit.js";
import type { Step } from "./model.js";
import { parseSpec } from "./parse.js";

const goto = (url: string, browsers?: SupportedBrowser[]) =>
  ({
    kind: "goto",
    url,
    ...(browsers && { browsers }),
  }) as Step;

const CHROME_ONLY = [
  'if (browserName === "chrome") {',
  '  await page.goto("/c");',
  "}",
];

describe("a step limited to some browsers", () => {
  it("is written in an if on browserName, one browser with ===", () => {
    assert.equal(
      stepToSource(goto("/c", ["chrome"])),
      'if (browserName === "chrome") {\n  await page.goto("/c");\n}',
    );
  });

  it("is written with includes for several browsers, in the order given", () => {
    assert.equal(
      stepToSource(goto("/c", ["firefox", "chrome"])),
      'if (["firefox", "chrome"].includes(browserName)) {\n  await page.goto("/c");\n}',
    );
  });

  it("is the plain statement with an empty list", () => {
    assert.equal(stepToSource(goto("/c", [])), 'await page.goto("/c");');
  });

  it("is read back as the step with its browsers, the whole if as its range", () => {
    const source = wrap(
      "await page.goto('/');",
      "// chrome only",
      ...CHROME_ONLY,
      'if (["chrome", "firefox"].includes(browserName)) {',
      "  await page.getByCss('b').click();",
      "}",
    );
    const [, one, several] = parseSpec(source)[0]!.steps;
    assert.deepEqual(one!.step, goto("/c", ["chrome"]));
    assert.equal(source.slice(one!.start, one!.end), CHROME_ONLY.join("\n  "));
    assert.equal(source.slice(one!.anchor, one!.start), "// chrome only\n  ");
    assert.deepEqual(several!.step, {
      kind: "click",
      locator: { chain: [{ method: "getByCss", css: "b" }], fallbacks: [] },
      browsers: ["chrome", "firefox"],
    });
  });

  it("round-trips through emit and parse", () => {
    const steps: Step[] = [
      goto("/a", ["firefox"]),
      goto("/b", ["chrome", "firefox"]),
      {
        kind: "expect",
        locator: {
          chain: [{ method: "getByText", text: "Hi" }],
          fallbacks: [],
        },
        not: true,
        expectation: { matcher: "toBeVisible" },
        browsers: ["chrome"],
      },
      { kind: "waitForNetworkIdle", browsers: ["firefox", "chrome"] },
    ];
    for (const step of steps) {
      const lines = stepToSource(step).split("\n");
      assert.deepEqual(stepsOf(wrap(...lines)), [step]);
    }
  });

  const custom: [string, string[]][] = [
    [
      "an else",
      [
        'if (browserName === "chrome") {',
        "  await page.goto('/');",
        "} else {",
        "  await page.goto('/f');",
        "}",
      ],
    ],
    [
      "two statements",
      [
        'if (browserName === "chrome") {',
        "  await page.goto('/');",
        "  await page.goto('/x');",
        "}",
      ],
    ],
    [
      "!==",
      ['if (browserName !== "chrome") {', "  await page.goto('/');", "}"],
    ],
    ["==", ['if (browserName == "chrome") {', "  await page.goto('/');", "}"]],
    [
      "an unknown browser",
      ['if (browserName === "safari") {', "  await page.goto('/');", "}"],
    ],
    ["a variable", ["if (isChrome) {", "  await page.goto('/');", "}"]],
    [
      "the browser on the left",
      ['if ("chrome" === browserName) {', "  await page.goto('/');", "}"],
    ],
    [
      "a list of one",
      [
        'if (["chrome"].includes(browserName)) {',
        "  await page.goto('/');",
        "}",
      ],
    ],
    [
      "a browser listed twice",
      [
        'if (["chrome", "chrome"].includes(browserName)) {',
        "  await page.goto('/');",
        "}",
      ],
    ],
    [
      "a list with an unknown browser",
      [
        'if (["chrome", "safari"].includes(browserName)) {',
        "  await page.goto('/');",
        "}",
      ],
    ],
    [
      "a statement the codec does not know",
      ['if (browserName === "chrome") {', "  const x = 1;", "}"],
    ],
    ["no block", ["if (browserName === \"chrome\") await page.goto('/');"]],
    ["an empty block", ['if (browserName === "chrome") {', "}"]],
    [
      "a comment in the block",
      [
        'if (browserName === "chrome") {',
        "  // why",
        "  await page.goto('/');",
        "}",
      ],
    ],
    [
      "a comment after the statement",
      [
        'if (browserName === "chrome") {',
        "  await page.goto('/'); // why",
        "}",
      ],
    ],
  ];
  for (const [name, lines] of custom)
    it(`stays custom with ${name}`, () => {
      const source = wrap(...lines);
      const [only] = parseSpec(source)[0]!.steps;
      assert.deepEqual(only!.step, {
        kind: "custom",
        code: lines.join("\n  "),
      });
    });
});

describe("editing around and with a step limited to some browsers", () => {
  const source = wrap(
    "await page.goto('/');",
    ...CHROME_ONLY,
    "await page.goto('/z');",
  );

  it("an edit of another step keeps its bytes", () => {
    const next = applyEdit(source, {
      op: "replace",
      test: 0,
      index: 0,
      step: goto("/home"),
    });
    assert.equal(
      next,
      source.replace("await page.goto('/');", 'await page.goto("/home");'),
    );
  });

  it("is replaced as a whole, by a plain step or one for other browsers", () => {
    const plain = applyEdit(source, {
      op: "replace",
      test: 0,
      index: 1,
      step: goto("/p"),
    });
    assert.equal(
      plain,
      source.replace(CHROME_ONLY.join("\n  "), 'await page.goto("/p");'),
    );
    const firefox = applyEdit(source, {
      op: "replace",
      test: 0,
      index: 1,
      step: goto("/c", ["firefox"]),
    });
    assert.equal(
      firefox,
      source
        .replace('browserName === "chrome"', 'browserName === "firefox"')
        .replace(
          "{ page, env, secrets }",
          "{ page, env, secrets, browserName }",
        ),
    );
  });

  it("is removed with all its lines", () => {
    const next = applyEdit(source, { op: "remove", test: 0, index: 1 });
    assert.equal(next, wrap("await page.goto('/');", "await page.goto('/z');"));
  });

  it("is moved with all its lines", () => {
    const next = applyEdit(source, { op: "move", test: 0, from: 1, to: 2 });
    assert.equal(
      next,
      wrap("await page.goto('/');", "await page.goto('/z');", ...CHROME_ONLY),
    );
    assert.deepEqual(stepsOf(next)[2], goto("/c", ["chrome"]));
  });

  it("inserted, it is indented like the steps around it and adds browserName to the parameters", () => {
    const next = applyEdit(wrap("await page.goto('/');"), {
      op: "insert",
      test: 0,
      index: 1,
      step: goto("/c", ["chrome"]),
    });
    assert.equal(
      next,
      wrap(
        "await page.goto('/');",
        ...CHROME_ONLY.map((l) => l.replace("'", '"')),
      ).replace(
        "{ page, env, secrets }",
        "{ page, env, secrets, browserName }",
      ),
    );
    assert.deepEqual(stepsOf(next)[1], goto("/c", ["chrome"]));
  });

  it("does not add browserName twice", () => {
    const start = applyEdit(wrap(), {
      op: "insert",
      test: 0,
      index: 0,
      step: goto("/a", ["chrome"]),
    });
    const next = applyEdit(start, {
      op: "insert",
      test: 0,
      index: 1,
      step: goto("/b", ["firefox"]),
    });
    assert.equal(next.match(/browserName }/g)?.length, 1);
    assert.deepEqual(stepsOf(next), [
      goto("/a", ["chrome"]),
      goto("/b", ["firefox"]),
    ]);
  });

  it("inserted into an empty body, one level deeper than the closing brace", () => {
    const empty =
      'import { test } from "samurai";\n\ntest("t", async () => {});\n';
    const next = applyEdit(empty, {
      op: "insert",
      test: 0,
      index: 0,
      step: goto("/c", ["chrome"]),
    });
    assert.equal(
      next,
      'import { test } from "samurai";\n\ntest("t", async ({ browserName }) => {\n  if (browserName === "chrome") {\n    await page.goto("/c");\n  }\n});\n',
    );
  });

  it("refuses an unknown browser or one listed twice", () => {
    const insert = (browsers: string[]) =>
      applyEdit(source, {
        op: "insert",
        test: 0,
        index: 0,
        step: goto("/x", browsers as never),
      });
    assert.throws(
      () => insert(["safari"]),
      /applyEdit\(\): unknown browser "safari"/,
    );
    assert.throws(
      () => insert(["chrome", "chrome"]),
      /applyEdit\(\): browser "chrome" is listed twice/,
    );
  });
});

describe("a store step and browsers", () => {
  it("is not read as limited to a browser: inside the if, the steps after it could not read its value", () => {
    const [step] = stepsOf(
      wrap(
        'if (browserName === "chrome") {',
        "  const total = await page.url();",
        "}",
      ),
    );
    assert.equal(step?.kind, "custom");
  });

  it("is refused with browsers when written", () => {
    assert.throws(
      () =>
        applyEdit(wrap("await page.goto('/');"), {
          op: "insert",
          test: 0,
          index: 1,
          step: {
            kind: "store",
            name: "total",
            source: { from: "url" },
            browsers: ["chrome"],
          },
        }),
      /a store step runs in every browser/,
    );
  });
});
