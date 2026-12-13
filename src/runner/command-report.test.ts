import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listReport, runReport, splitRunOutput } from "./command-report.js";

const line = (value: unknown) => JSON.stringify(value);

const RUN = [
  line({
    type: "run-start",
    environment: "dev",
    total: 3,
    browsers: ["firefox"],
  }),
  "hello from a spec",
  line({
    type: "test-start",
    name: "a",
    file: "/p/a.spec.ts",
    browser: "firefox",
  }),
  line({
    type: "test-end",
    name: "a",
    file: "/p/a.spec.ts",
    browser: "firefox",
    result: { name: "a", status: "success", duration: 12, startTime: 1 },
  }),
  line({
    type: "test-end",
    name: "b",
    file: "/p/a.spec.ts",
    browser: "firefox",
    group: "smoke",
    result: {
      name: "b",
      status: "failed",
      duration: 30,
      message: "expected 1 to be 2",
      type: "assertion",
      expected: 2,
      actual: 1,
      stack: "at somewhere",
      retry: 1,
    },
  }),
  line({
    type: "test-end",
    name: "c",
    file: "/p/a.spec.ts",
    browser: "firefox",
    result: { name: "c", status: "skipped", duration: 0, annotation: "skip" },
  }),
  line({
    type: "run-end",
    summary: { status: "failed", duration: 99, tests: [] },
  }),
  "",
].join("\n");

describe("run report", () => {
  it("splits the run's events from what the specs printed", () => {
    const { events, output } = splitRunOutput(RUN);
    assert.equal(events.length, 6);
    assert.deepEqual(output, ["hello from a spec"]);
  });

  it("reports each test with its error, the counts and the verdict", () => {
    const report = runReport(RUN, "/p")!;
    assert.equal(report.status, "failed");
    assert.deepEqual(
      [report.passed, report.failed, report.skipped, report.durationMs],
      [1, 1, 1, 99],
    );
    assert.deepEqual(report.tests[0], {
      name: "a",
      file: "a.spec.ts",
      browser: "firefox",
      status: "passed",
      durationMs: 12,
    });
    assert.deepEqual(report.tests[1], {
      name: "b",
      file: "a.spec.ts",
      browser: "firefox",
      group: "smoke",
      status: "failed",
      durationMs: 30,
      retry: 1,
      error: {
        message: "expected 1 to be 2",
        type: "assertion",
        expected: 2,
        actual: 1,
      },
    });
    assert.equal(report.tests[2]!.status, "skipped");
    assert.deepEqual(report.output, ["hello from a spec"]);
  });

  it("says where a test failed, what the page looked like and what it logged", () => {
    const failed = (name: string) =>
      line({
        type: "test-end",
        name,
        file: "/p/tests/a.spec.ts",
        browser: "firefox",
        result: {
          status: "failed",
          message: "no such button",
          type: "error",
          stack: `Error: no such button
    at Locator.click (/p/node_modules/@revektory/samurai-framework/dist/locator.js:9:1)
    at async file:///p/tests/a.spec.ts:12:9
    at node:internal/process:1:1`,
          evidence: {
            page: `failures/${name}/page.txt`,
            screenshot: `failures/${name}/page.png`,
          },
          logs: [
            { level: "info", text: "hello" },
            { level: "error", text: "TypeError: x is undefined" },
          ],
          previousAttempts: [{ message: "timed out", type: "timeout" }],
        },
      });
    const run = [
      ...["a", "b", "c", "d"].map(failed),
      line({ type: "run-end", summary: { status: "failed", duration: 1 } }),
    ].join("\n");
    const { tests } = runReport(run, "/p", (file) =>
      file.includes("/b/") ? "x".repeat(7000) : `the page of ${file}`,
    )!;
    assert.deepEqual(tests[0], {
      name: "a",
      file: "tests/a.spec.ts",
      browser: "firefox",
      status: "failed",
      error: {
        message: "no such button",
        type: "error",
        at: "tests/a.spec.ts:12:9",
      },
      page: {
        text: "the page of /p/result/failures/a/page.txt",
        textFile: "result/failures/a/page.txt",
        screenshotFile: "result/failures/a/page.png",
      },
      pageErrors: ["TypeError: x is undefined"],
      previousErrors: ["timed out"],
    });
    assert.match(
      tests[1]!.page!.text!,
      /^x{6000}\n… \[the rest is in result\/failures\/b\/page\.txt\]$/,
    );
    // the pages of the first three; the rest are files to open
    assert.equal(tests[3]!.page!.text, undefined);
    assert.ok(tests[3]!.page!.textFile);
  });

  it("counts quarantined failures apart and marks them; the verdict is the run's", () => {
    const run = [
      line({
        type: "test-end",
        name: "held",
        file: "/p/a.spec.ts",
        browser: "firefox",
        result: {
          name: "held",
          status: "failed",
          duration: 5,
          message: "boom",
          type: "error",
          quarantined: true,
        },
      }),
      line({
        type: "run-end",
        summary: { status: "success", duration: 9, tests: [] },
      }),
    ].join("\n");
    const report = runReport(run, "/p")!;
    assert.equal(report.status, "passed");
    assert.deepEqual(
      [report.passed, report.failed, report.quarantined],
      [0, 0, 1],
    );
    assert.equal(report.tests[0]!.quarantined, true);
    assert.equal(report.tests[0]!.error?.message, "boom");
    assert.equal(runReport(RUN, "/p")!.quarantined, undefined);
  });

  it("is undefined for a run that never ended", () => {
    assert.equal(runReport("not json\n", "/p"), undefined);
  });

  it("keeps only the last lines of a chatty spec", () => {
    const chatty = [
      ...Array.from({ length: 80 }, (_, i) => `line ${i}`),
      line({ type: "run-end", summary: { status: "success", duration: 1 } }),
    ].join("\n");
    const report = runReport(chatty, "/p")!;
    assert.equal(report.status, "passed");
    assert.equal(report.output!.length, 50);
    assert.equal(report.output![49], "line 79");
  });
});

describe("list report", () => {
  it("reads the array samurai list prints last, and keeps what the specs printed before it", () => {
    assert.deepEqual(
      listReport('hello\n[\n  {\n    "name": "a"\n  }\n]\n', "/p"),
      {
        tests: [{ name: "a" }],
        output: ["hello"],
      },
    );
    assert.deepEqual(listReport("[]\n", "/p"), { tests: [] });
    assert.equal(listReport("no tests here\n", "/p"), undefined);
  });

  it("gives each spec file relative to the project folder, the form run_tests and list_tests take", () => {
    const listed = JSON.stringify([
      {
        id: "a.spec.ts::a",
        name: "a",
        file: "/p/tests/a.spec.ts",
        relativeFile: "a.spec.ts",
      },
    ]);
    assert.deepEqual(listReport(`${listed}\n`, "/p"), {
      tests: [{ id: "a.spec.ts::a", name: "a", file: "tests/a.spec.ts" }],
    });
  });
});
