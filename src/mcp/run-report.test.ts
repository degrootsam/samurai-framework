import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listReport, runReport, splitRunOutput } from "./run-report.js";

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
    const report = runReport(RUN)!;
    assert.equal(report.status, "failed");
    assert.deepEqual(
      [report.passed, report.failed, report.skipped, report.durationMs],
      [1, 1, 1, 99],
    );
    assert.deepEqual(report.tests[0], {
      name: "a",
      file: "/p/a.spec.ts",
      browser: "firefox",
      status: "passed",
      durationMs: 12,
    });
    assert.deepEqual(report.tests[1], {
      name: "b",
      file: "/p/a.spec.ts",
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

  it("is undefined for a run that never ended", () => {
    assert.equal(runReport("not json\n"), undefined);
  });

  it("keeps only the last lines of a chatty spec", () => {
    const chatty = [
      ...Array.from({ length: 80 }, (_, i) => `line ${i}`),
      line({ type: "run-end", summary: { status: "success", duration: 1 } }),
    ].join("\n");
    const report = runReport(chatty)!;
    assert.equal(report.status, "passed");
    assert.equal(report.output!.length, 50);
    assert.equal(report.output![49], "line 79");
  });
});

describe("list report", () => {
  it("reads the array samurai list prints last, and keeps what the specs printed before it", () => {
    assert.deepEqual(listReport('hello\n[\n  {\n    "name": "a"\n  }\n]\n'), {
      tests: [{ name: "a" }],
      output: ["hello"],
    });
    assert.deepEqual(listReport("[]\n"), { tests: [] });
    assert.equal(listReport("no tests here\n"), undefined);
  });
});
