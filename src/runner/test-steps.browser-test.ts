import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import type { DomSnapshotMode } from "../types/config.js";
import type { RunEvent } from "./reporter.js";
import { browserConfig } from "../testing/test-browser.js";
import { runTests } from "./run.js";

const API = path.resolve("src/api.ts");

/** Larger than what a snapshot keeps in itself, so it is stored once for the run */
const CSS = Array.from(
  { length: 60 },
  (_, i) => `.rule-${i} { color: rgb(${i}, 2, 3); padding: ${i}px; }`,
).join("\\n");

const SPEC = `import { expect, test } from ${JSON.stringify(API)};
test("checkout", async ({ page }) => {
  await page.setContent("<style>${CSS}</style><input id='pw' type='password'><button>Pay</button><p>Ready</p>");
  await page.locator("#pw").fill("hunter2");
  await test.step("Pay", async () => {
    await page.getByRole("button", { name: "Pay" }).click();
    await expect(page.getByText("Ready")).toBeVisible();
  });
  const answer = 41 + 1;
  await expect(page.getByText("Ready")).toBeVisible();
});
test("fails", async ({ page }) => {
  await page.setContent("<p>Ready</p>");
  await expect(page.getByText("Gone")).toBeVisible({ timeout: 500 });
  await page.getByText("Ready").click();
});
test("mismatch", async ({ page }) => {
  await page.setContent("<h1>Cart</h1><p data-testid='total'>9</p>");
  await expect(page.getByTestId("total")).toHaveText("10");
});
`;

interface Snapshot {
  when: string;
  step?: number;
  path?: string;
  target?: {
    box: { width: number; height: number };
    attribute?: { name: string; value: string };
  };
}

interface Entry {
  name: string;
  status: string;
  stepResults?: unknown[];
  domSnapshots?: Snapshot[];
}

let port = 9262;

async function run(mode?: DomSnapshotMode) {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-project-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  mkdirSync(path.join(dir, "specs"));
  writeFileSync(path.join(dir, "specs/a.spec.ts"), SPEC);
  const events: RunEvent[] = [];
  const { tests } = await runTests({
    projectDir: dir,
    config: {
      ...browserConfig(),
      srcDir: "./specs",
      timeout: 30000,
      expect: { timeout: 500 },
      ...(mode && { domSnapshot: mode }),
    },
    dataDir: path.join(dir, "data"),
    headless: true,
    workers: 1,
    port: port++,
    onEvent: (event) => events.push(event),
  });
  const byName = Object.fromEntries(
    (tests as Entry[]).map((entry) => [entry.name, entry]),
  );
  return { dir, tests: byName, events };
}

/** The shape of the step results, without the times */
const shape = (results: unknown[] | undefined): unknown =>
  results?.map((entry) => {
    const { duration, startedAt, steps, action, ...rest } = entry as {
      duration?: number;
      startedAt?: number;
      steps?: unknown[];
      action?: { kind: string };
    };
    return {
      ...rest,
      ...(action && { kind: action.kind }),
      timed: duration !== undefined && (steps !== undefined || startedAt! > 0),
      ...(steps && { steps: shape(steps) }),
    };
  });

const html = (dir: string, file: string) =>
  gunzipSync(readFileSync(path.join(dir, "result", file))).toString("utf8");

test(
  "a result lists every step of its test, how it went and how long it took",
  { timeout: 120000 },
  async () => {
    const { tests, events, dir } = await run();
    assert.deepEqual(shape(tests.checkout?.stepResults), [
      { step: 1, status: "passed", kind: "custom", timed: true },
      { step: 2, status: "passed", kind: "fill", timed: true },
      {
        group: "Pay",
        status: "passed",
        timed: true,
        steps: [
          { step: 3, status: "passed", kind: "click", timed: true },
          { step: 4, status: "passed", kind: "expect", timed: true },
        ],
      },
      { step: 5, status: "passed", kind: "custom", timed: false },
      { step: 6, status: "passed", kind: "expect", timed: true },
    ]);
    assert.deepEqual(shape(tests.fails?.stepResults), [
      { step: 1, status: "passed", kind: "custom", timed: true },
      // The codec reads an expectation with options as code
      { step: 2, status: "failed", kind: "custom", timed: true },
      { step: 3, status: "not-run", kind: "click", timed: false },
    ]);
    const steps = events.flatMap((event) =>
      event.type === "test-step" && event.name === "checkout"
        ? [`${event.step}/${event.total}`]
        : [],
    );
    assert.deepEqual(steps, ["1/6", "2/6", "3/6", "4/6", "6/6"]);
    // The default keeps only the failure's snapshot, at the step that failed
    assert.equal(tests.checkout?.domSnapshots, undefined);
    assert.deepEqual(
      tests.fails?.domSnapshots?.map(({ when, step }) => ({ when, step })),
      [{ when: "failure", step: 2 }],
    );
    // The failing step's element, marked: its locator is the step codec's
    const [failure] = tests.mismatch?.domSnapshots ?? [];
    assert.deepEqual(failure?.target?.attribute, {
      name: "data-testid",
      value: "total",
    });
    assert.ok(failure!.target!.box.width > 0);
    assert.match(
      html(dir, failure!.path!),
      /<p data-samurai-target="" data-testid="total">9<\/p>/,
    );
    // The step that is code to the codec has no target
    assert.equal(tests.fails?.domSnapshots?.[0]?.target, undefined);
    assert.equal(existsSync(path.join(dir, "result", "dom")), false);
  },
);

test(
  "each-step keeps a snapshot after every step that used the page, masked, its stylesheet stored once",
  { timeout: 120000 },
  async () => {
    const { tests, dir } = await run("each-step");
    const snapshots = tests.checkout?.domSnapshots ?? [];
    assert.deepEqual(
      snapshots.map(({ when, step }) => `${when} ${step}`),
      ["after 1", "after 2", "after 3", "after 4", "after 6"],
    );
    const resources = readdirSync(path.join(dir, "result", "dom", "resources"));
    assert.equal(resources.length, 1);
    assert.match(resources[0]!, /^[0-9a-f]{64}\.css$/);
    assert.match(
      readFileSync(
        path.join(dir, "result", "dom", "resources", resources[0]!),
        "utf8",
      ),
      /\.rule-59 \{/,
    );
    for (const { path: file } of snapshots) {
      const page = html(dir, file!);
      assert.match(
        page,
        new RegExp(
          `<link rel="stylesheet" href="samurai-resource:${resources[0]}">`,
        ),
      );
      assert.doesNotMatch(page, /\.rule-1 \{|<script|hunter2/);
    }
    assert.match(
      html(dir, snapshots[1]!.path!),
      /<input id="pw" type="password" value="••••">/,
    );
    // The failed test keeps its steps' snapshots, the page as the failing step found it, and the failure's own
    const fails = tests.fails?.domSnapshots ?? [];
    assert.deepEqual(
      fails.map(({ when, step }) => `${when} ${step}`),
      ["after 1", "before 2", "failure 2"],
    );
    assert.equal(fails[1]!.path, fails[0]!.path);
  },
);

test(
  "retain-on-failure keeps the steps' snapshots of a failed test only",
  { timeout: 120000 },
  async () => {
    const { tests, dir } = await run("retain-on-failure");
    assert.equal(tests.checkout?.domSnapshots, undefined);
    assert.deepEqual(
      tests.fails?.domSnapshots?.map(({ when, step }) => `${when} ${step}`),
      ["after 1", "before 2", "failure 2"],
    );
    const kept = tests.fails!.domSnapshots![0]!.path!;
    assert.ok(existsSync(path.join(dir, "result", kept)));
    const folders = readdirSync(path.join(dir, "result", "dom"), {
      recursive: true,
    }).map(String);
    assert.ok(
      !folders.some((folder) => folder.includes("checkout")),
      `nothing is left of the passed test: ${folders.join(", ")}`,
    );
  },
);
