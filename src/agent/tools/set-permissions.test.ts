import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type Page from "../../browser/page.js";
import { applyEdit } from "../../steps/edit.js";
import { parseSpec } from "../../steps/parse.js";
import { StepRecorder } from "../recording.js";
import type { Snapshotter } from "../snapshot.js";
import type { AgentEvent, PermissionsQuestion } from "../types.js";
import type { ToolContext } from "./context.js";
import { OriginPolicy } from "./origins.js";
import { setPermissions } from "./set-permissions.js";

const dir = mkdtempSync(path.join(os.tmpdir(), "set-permissions-"));
let counter = 0;

const EXISTING = `import { test } from "@revektory/samurai-framework";

test("t", {
  use: { locale: "nl-NL", permissions: ["camera"] },
}, async ({ page }) => {
  await page.goto("http://x.test/");
});
`;

function setup(
  options: { allow?: boolean; spec?: string; runPermissions?: string[] } = {},
) {
  const file = path.join(dir, `run-${++counter}.spec.ts`);
  if (options.spec) writeFileSync(file, options.spec);
  const calls: string[] = [];
  const asked: PermissionsQuestion[] = [];
  const events: AgentEvent[] = [];
  const page = {
    context: () => ({
      use: async (use: object) => calls.push(`use ${JSON.stringify(use)}`),
    }),
  } as unknown as Page;
  const steps = new StepRecorder(
    options.spec ? { file, test: 0 } : { file, create: "t" },
  );
  const context: ToolContext = {
    page,
    browserName: "firefox",
    snapshots: {} as Snapshotter,
    steps,
    origins: new OriginPolicy(["http://localhost"]),
    secrets: { allowed: [], get: () => undefined, sites: () => [], },
    vision: false,
    actionTimeout: 1000,
    ask: async () => "",
    finish: () => undefined,
    emit: (event) => events.push(event),
    secretOnScreen: false,
  };
  const tool = setPermissions(steps, {
    browser: {
      grantPermissions: async (names) => void calls.push(`grant ${names}`),
    },
    use: { permissions: (options.runPermissions ?? []) as never },
    approve: async (question) => {
      asked.push(question);
      return options.allow ?? true;
    },
  })(context);
  const now = () => readFileSync(file, "utf8");
  return {
    calls,
    asked,
    events,
    steps,
    now,
    use: () => parseSpec(now())[0]!.use,
    call: (args: unknown) => tool.run(args),
  };
}

const HERE = { latitude: 52.37, longitude: 4.9 };

test("with a yes, the test gets the permissions and the location, and the page has them at once", async () => {
  const run = setup();
  const before = run.now();
  const result = await run.call({
    permissions: ["geolocation"],
    location: HERE,
    reason: "The store finder asks where you are.",
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(run.asked, [
    {
      permissions: ["geolocation"],
      location: HERE,
      reason: "The store finder asks where you are.",
    },
  ]);
  assert.deepEqual(run.use(), {
    permissions: ["geolocation"],
    geolocation: HERE,
  });
  assert.deepEqual(run.calls, [
    "grant geolocation",
    `use {"geolocation":${JSON.stringify(HERE)}}`,
  ]);
  const change = {
    before: {},
    after: { permissions: ["geolocation"], geolocation: HERE },
    reason: "The store finder asks where you are.",
  };
  assert.deepEqual(
    run.events.filter((e) => e.type === "permissions"),
    [{ type: "permissions", change, source: run.now() }],
  );
  assert.deepEqual(run.steps.permissions, change);
  // Undo, as the app does it: the test's own use as it was
  assert.equal(
    applyEdit(run.now(), {
      op: "use",
      test: 0,
      permissions: [],
      geolocation: null,
    }),
    before,
  );
});

test("the permissions the run already has stay, and the test's other use options are kept", async () => {
  const run = setup({ spec: EXISTING, runPermissions: ["notifications"] });
  const result = await run.call({
    permissions: ["geolocation"],
    location: HERE,
    reason: "The map asks where you are.",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(run.use(), {
    permissions: ["geolocation", "notifications", "camera"],
    geolocation: HERE,
  });
  assert.match(run.now(), /locale: "nl-NL"/);
  assert.deepEqual(run.steps.permissions?.before, { permissions: ["camera"] });
  // Undo puts back exactly what the test had
  assert.equal(
    applyEdit(run.now(), {
      op: "use",
      test: 0,
      permissions: ["camera"],
      geolocation: null,
    }),
    EXISTING,
  );
});

test("a second change keeps the first before, so one undo puts the test back", async () => {
  const run = setup();
  await run.call({ permissions: ["camera"], reason: "Scans a code." });
  await run.call({
    permissions: ["geolocation"],
    location: HERE,
    reason: "Finds the shop.",
  });
  assert.deepEqual(run.steps.permissions, {
    before: {},
    after: { permissions: ["geolocation", "camera"], geolocation: HERE },
    reason: "Finds the shop.",
  });
});

test("without a yes the test and the page stay as they are, and the agent is told", async () => {
  const run = setup({ allow: false });
  const before = run.now();
  const result = await run.call({
    permissions: ["camera"],
    reason: "Scans a code.",
  });
  assert.equal(result.ok, false);
  assert.match(
    !result.ok ? result.error : "",
    /the person did not allow it; the test is unchanged/,
  );
  assert.equal(run.now(), before);
  assert.deepEqual(run.calls, []);
  assert.equal(run.steps.permissions, undefined);
  assert.equal(
    run.events.some((e) => e.type === "permissions"),
    false,
  );
});

test("a permission SAMURAI does not know is refused before anyone is asked", async () => {
  const run = setup();
  const result = await run.call({ permissions: ["push"], reason: "x" });
  assert.equal(result.ok, false);
  assert.deepEqual(run.asked, []);
});

test("geolocation without a location is refused before anyone is asked: the browser would have no position to give", async () => {
  const run = setup();
  const result = await run.call({
    permissions: ["geolocation"],
    reason: "Finds the shop.",
  });
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.error : "", /geolocation needs a location/);
  assert.deepEqual(run.asked, []);
  assert.deepEqual(run.calls, []);
});
