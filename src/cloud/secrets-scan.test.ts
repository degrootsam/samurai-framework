import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isFlowFile,
  isScanned,
  scanFiles,
  scanSecrets,
  scanUsage,
} from "./secrets-scan.js";

describe("the scan of the secrets a test reads", () => {
  it("finds the dot, bracket and optional forms", () => {
    assert.deepEqual(
      scanSecrets(`
        await page.fill("#p", secrets.ADMIN_PASSWORD);
        const a = secrets["API_TOKEN"], b = secrets['DB_URL'], c = secrets?.OPT_ONE, d = secrets?.["OPT_TWO"];
        const { x } = { x: secrets . SPACED };
      `),
      ["ADMIN_PASSWORD", "API_TOKEN", "DB_URL", "OPT_ONE", "OPT_TWO", "SPACED"],
    );
  });
  it("ignores comments", () => {
    assert.deepEqual(
      scanSecrets(`// secrets.LINE_COMMENT
        /* secrets.BLOCK_COMMENT
           secrets["BLOCK_TWO"] */
        const x = secrets.REAL; // secrets.TRAILING`),
      ["REAL"],
    );
  });
  it("ignores names in other strings and in the text of template literals, and template names", () => {
    assert.deepEqual(
      scanSecrets(
        "const m = 'use secrets.IN_STRING'; const n = \"secrets.IN_DOUBLE\"; const t = `see secrets.IN_TEMPLATE`; const u = secrets[`TEMPLATE_NAME`]; const v = secrets[`${which}`];",
      ),
      [],
    );
  });
  it("reads the code inside a template's interpolation", () => {
    assert.deepEqual(
      scanSecrets(
        "const t = `login ${secrets.INSIDE} and ${ {a: 1}.a } ${secrets['TWO']}`; secrets.AFTER;",
      ),
      ["AFTER", "INSIDE", "TWO"],
    );
  });
  it("takes only the framework's names, and a name that is not static is not reported", () => {
    assert.deepEqual(
      scanSecrets(
        `secrets.lower; secrets.Mixed; secrets["bad name"]; secrets[name]; secrets.${"A".repeat(65)}; secrets.OK1; mysecrets.NOPE; secrets.A_B`,
      ),
      ["A_B", "OK1"],
    );
  });
  it("makes one sorted list of many files, and knows which files to read", () => {
    assert.deepEqual(scanFiles(["secrets.B", "secrets.A; secrets.B"]), [
      "A",
      "B",
    ]);
    assert.equal(isScanned("tests/a.spec.ts"), true);
    assert.equal(isScanned("a.mjs"), true);
    assert.equal(isScanned("a.json"), false);
  });
});

describe("the count of files and flows per secret", () => {
  const spec = (path: string, body: string) => ({ path, text: body });
  const flow = (...ids: string[]) => ({
    path: "flows/x.flow.json",
    text: JSON.stringify({
      nodes: ids.map((testId, i) => ({
        id: `n${i}`,
        kind: "test",
        ref: { testId },
      })),
    }),
  });
  it("counts the distinct files that read a name, once per file", () => {
    const { names, counts } = scanUsage([
      spec("src/a.spec.ts", "secrets.PW; secrets.PW; secrets.TOKEN"),
      spec("src/b.spec.ts", "secrets.PW"),
      spec("src/c.spec.ts", "nothing"),
    ]);
    assert.deepEqual(names, ["PW", "TOKEN"]);
    assert.deepEqual(counts, {
      PW: { files: 2, flows: 0 },
      TOKEN: { files: 1, flows: 0 },
    });
  });
  it("counts a flow once for a name, however many of its tests read it, and matches the id's file by path suffix", () => {
    const specs = [
      spec("src/a.spec.ts", "secrets.PW"),
      spec("src/deep/b.spec.ts", "secrets.PW"),
      spec("src/c.spec.ts", "secrets.OTHER"),
    ];
    const { counts } = scanUsage(specs, [
      flow("a.spec.ts::one", "deep/b.spec.ts::two"),
      { path: "flows/y.flow.json", text: "{ not json" },
      {
        path: "flows/z.flow.json",
        text: JSON.stringify({ nodes: [{ ref: { group: "G" } }] }),
      },
    ]);
    assert.deepEqual(counts.PW, { files: 2, flows: 1 });
    assert.deepEqual(counts.OTHER, { files: 1, flows: 0 });
  });
  it("knows a flow file by its path", () => {
    assert.equal(isFlowFile("flows/checkout.flow.json"), true);
    assert.equal(isFlowFile("src/flows/checkout.flow.json"), false);
    assert.equal(isFlowFile("flows/a/b.flow.json"), false);
  });
});
