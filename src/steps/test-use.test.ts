import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit } from "./edit.js";
import { parseSpec } from "./parse.js";

const one = (options: string) =>
  `test("t", ${options}async ({ page }) => {\n  await page.goto("/");\n});\n`;

const use = (source: string) => parseSpec(source)[0]!.use;

describe("a test's own use option", () => {
  it("reads its permissions and its location, and keeps the steps parsed", () => {
    const source = one(
      '{ use: { permissions: ["geolocation", "camera"], geolocation: { latitude: 52.37, longitude: -4.9, accuracy: 10 } } }, ',
    );
    assert.deepEqual(use(source), {
      permissions: ["geolocation", "camera"],
      geolocation: { latitude: 52.37, longitude: -4.9, accuracy: 10 },
    });
    assert.equal(parseSpec(source)[0]!.steps.length, 1);
  });

  it("leaves use out without both, and reads past other use options", () => {
    assert.equal(use(one("")), undefined);
    assert.equal(use(one('{ use: { locale: "nl-NL" } }, ')), undefined);
    assert.equal(use(one("{ use: { permissions: [] } }, ")), undefined);
    assert.deepEqual(
      use(
        one('{ use: { locale: "nl-NL", permissions: ["notifications"] } }, '),
      ),
      { permissions: ["notifications"] },
    );
  });

  it("does not parse a test whose permissions or location it cannot read", () => {
    for (const options of [
      "{ use: shared }, ",
      "{ use: { ...shared } }, ",
      "{ use: { permissions: names } }, ",
      '{ use: { permissions: ["push"] } }, ',
      "{ use: { geolocation: { latitude: lat, longitude: 4 } } }, ",
      "{ use: { geolocation: null } }, ",
    ])
      assert.deepEqual(parseSpec(one(options)), [], options);
  });

  it("sets permissions and a location in a test without options, and takes both out again byte for byte", () => {
    const before = one("");
    const set = applyEdit(before, {
      op: "use",
      test: 0,
      permissions: ["geolocation"],
      geolocation: { latitude: 52.37, longitude: 4.9 },
    });
    assert.equal(
      set,
      one(
        '{ use: { permissions: ["geolocation"], geolocation: { latitude: 52.37, longitude: 4.9 } } }, ',
      ),
    );
    assert.equal(
      applyEdit(set, {
        op: "use",
        test: 0,
        permissions: [],
        geolocation: null,
      }),
      before,
    );
  });

  it("changes only the key it is given, inside a use object that has other options and a layout of its own", () => {
    const source = `test("t", {
  inputs: { email: "a@b.c" },
  use: {
    locale: "nl-NL",
    permissions: ["camera"],
  },
}, async ({ page }) => {});
`;
    const changed = applyEdit(source, {
      op: "use",
      test: 0,
      permissions: ["geolocation", "camera"],
    });
    assert.equal(
      changed,
      source.replace('["camera"]', '["geolocation", "camera"]'),
    );
    const located = applyEdit(changed, {
      op: "use",
      test: 0,
      geolocation: { latitude: 1, longitude: 2, accuracy: 3 },
    });
    assert.equal(
      located,
      changed.replace(
        '"camera"],\n',
        '"camera"],\n    geolocation: { latitude: 1, longitude: 2, accuracy: 3 },\n',
      ),
    );
    assert.equal(
      applyEdit(located, {
        op: "use",
        test: 0,
        permissions: [],
        geolocation: null,
      }),
      source.replace('\n    permissions: ["camera"],', ""),
    );
  });

  it("takes the use key out when nothing is left in it, and the options object when nothing else is", () => {
    assert.equal(
      applyEdit(
        one('{ inputs: { a: "1" }, use: { permissions: ["camera"] } }, '),
        {
          op: "use",
          test: 0,
          permissions: [],
        },
      ),
      one('{ inputs: { a: "1" } }, '),
    );
    assert.equal(
      applyEdit(one('{ use: { permissions: ["camera"] } }, '), {
        op: "use",
        test: 0,
        permissions: [],
      }),
      one(""),
    );
    // Nothing to take out: the source stays as it is
    assert.equal(
      applyEdit(one(""), {
        op: "use",
        test: 0,
        permissions: [],
        geolocation: null,
      }),
      one(""),
    );
  });

  it("adds use next to the options there are, and keeps a reason", () => {
    const source = `test.skip("t", { reason: "later" }, async () => {});\n`;
    assert.equal(
      applyEdit(source, { op: "use", test: 0, permissions: ["microphone"] }),
      `test.skip("t", { reason: "later", use: { permissions: ["microphone"] } }, async () => {});\n`,
    );
  });

  it("refuses what the runtime would refuse, before writing", () => {
    assert.throws(
      () =>
        applyEdit(one(""), {
          op: "use",
          test: 0,
          permissions: ["push" as never],
        }),
      /applyEdit\(\): unknown permission "push"/,
    );
    assert.throws(
      () =>
        applyEdit(one(""), {
          op: "use",
          test: 0,
          permissions: ["camera", "camera"],
        }),
      /applyEdit\(\): permission "camera" is listed twice/,
    );
    assert.throws(
      () =>
        applyEdit(one(""), {
          op: "use",
          test: 0,
          geolocation: { latitude: 91, longitude: 0 },
        }),
      /applyEdit\(\): latitude must be between -90 and 90/,
    );
  });

  it("a declare edit keeps the use option", () => {
    const source = one('{ use: { permissions: ["camera"] } }, ');
    assert.equal(
      applyEdit(source, { op: "declare", test: 0, outputs: ["id"] }),
      one('{ use: { permissions: ["camera"] }, outputs: ["id"] }, '),
    );
  });

  it("reads and writes the fixtures the test attaches, next to its other use options", () => {
    const source = one(
      '{ use: { locale: "nl-NL", fixtures: { customer: true, "audit": false } } }, ',
    );
    assert.deepEqual(use(source), {
      fixtures: { customer: true, audit: false },
    });
    const before = one("");
    const set = applyEdit(before, {
      op: "use",
      test: 0,
      fixtures: { customer: true, order: true },
    });
    assert.equal(
      set,
      one("{ use: { fixtures: { customer: true, order: true } } }, "),
    );
    assert.equal(applyEdit(set, { op: "use", test: 0, fixtures: {} }), before);
    assert.throws(
      () =>
        applyEdit(before, {
          op: "use",
          test: 0,
          fixtures: { "bad-name": true },
        }),
      /applyEdit\(\): fixture name "bad-name"/,
    );
  });

  it("does not parse a test whose attached fixtures it cannot read", () => {
    for (const options of [
      "{ use: { fixtures: attached } }, ",
      "{ use: { fixtures: { customer: on } } }, ",
    ])
      assert.deepEqual(parseSpec(one(options)), [], options);
  });

  it("reads and writes a fixture's option values, and passes over an options object it cannot read", () => {
    const parsed = parseSpec(
      one(
        '{ use: { fixtures: { order: true }, orderOptions: { items: 2, paid: true, note: "x" }, cartOptions: base } }, ',
      ),
    )[0];
    assert.deepEqual(parsed?.use, {
      fixtures: { order: true },
      fixtureOptions: { order: { items: 2, paid: true, note: "x" } },
    });
    const before = one("{ use: { fixtures: { order: true } } }, ");
    const set = applyEdit(before, {
      op: "use",
      test: 0,
      fixtureOptions: {
        order: { items: 3, "per page": 1, to: { city: "Utrecht" } },
      },
    });
    assert.equal(
      set,
      one(
        '{ use: { fixtures: { order: true }, orderOptions: { items: 3, "per page": 1, to: { city: "Utrecht" } } } }, ',
      ),
    );
    assert.deepEqual(parseSpec(set)[0]?.use?.fixtureOptions, {
      order: { items: 3, "per page": 1, to: { city: "Utrecht" } },
    });
    assert.equal(
      applyEdit(set, { op: "use", test: 0, fixtureOptions: { order: null } }),
      before,
    );
    assert.throws(() =>
      applyEdit(before, {
        op: "use",
        test: 0,
        fixtureOptions: { "Bad-name": { a: 1 } },
      }),
    );
  });
});
