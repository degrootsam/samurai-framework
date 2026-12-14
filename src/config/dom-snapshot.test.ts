import assert from "node:assert/strict";
import { test } from "node:test";
import {
  domSnapshotSettings,
  snapshotsSteps,
  validateDomSnapshotConfig,
} from "./dom-snapshot.js";

test("a failed test keeps a DOM snapshot unless the config or the environment says off", () => {
  assert.deepEqual(domSnapshotSettings(undefined, {}), {
    mode: "on-failure",
    mask: [],
  });
  assert.equal(domSnapshotSettings("off", {}).mode, "off");
  assert.deepEqual(domSnapshotSettings({ mask: [".iban"] }, {}), {
    mode: "on-failure",
    mask: [".iban"],
  });
  assert.equal(domSnapshotSettings({ mode: "off" }, {}).mode, "off");
});

test("SAMURAI_DOM_SNAPSHOT wins over the config's mode and keeps its mask", () => {
  assert.deepEqual(
    domSnapshotSettings(
      { mode: "on-failure", mask: ["#card"] },
      { SAMURAI_DOM_SNAPSHOT: "off" },
    ),
    { mode: "off", mask: ["#card"] },
  );
  assert.equal(
    domSnapshotSettings("off", { SAMURAI_DOM_SNAPSHOT: " on-failure " }).mode,
    "on-failure",
  );
  assert.equal(
    domSnapshotSettings("off", { SAMURAI_DOM_SNAPSHOT: "" }).mode,
    "off",
  );
  assert.throws(
    () => domSnapshotSettings(undefined, { SAMURAI_DOM_SNAPSHOT: "always" }),
    /SAMURAI_DOM_SNAPSHOT must be one of "off", "on-failure", "retain-on-failure", "each-step", got "always"/,
  );
});

test("domSnapshot must be a mode or an object with a mode and a mask", () => {
  validateDomSnapshotConfig({});
  validateDomSnapshotConfig({ domSnapshot: "off" });
  validateDomSnapshotConfig({ domSnapshot: { mask: [".iban"] } });
  assert.throws(
    () => validateDomSnapshotConfig({ domSnapshot: "always" } as never),
    /domSnapshot must be one of "off", "on-failure", "retain-on-failure", "each-step", got "always"/,
  );
  assert.throws(
    () => validateDomSnapshotConfig({ domSnapshot: { mode: 1 } } as never),
    /domSnapshot\.mode must be one of "off", "on-failure", "retain-on-failure", "each-step", got "1"/,
  );
  assert.throws(
    () =>
      validateDomSnapshotConfig({ domSnapshot: { mask: ".iban" } } as never),
    /domSnapshot\.mask must be a list of CSS selectors/,
  );
});

test("the step modes take a snapshot after every step", () => {
  assert.equal(domSnapshotSettings("each-step", {}).mode, "each-step");
  assert.equal(
    domSnapshotSettings(undefined, {
      SAMURAI_DOM_SNAPSHOT: "retain-on-failure",
    }).mode,
    "retain-on-failure",
  );
  validateDomSnapshotConfig({ domSnapshot: { mode: "each-step" } });
  assert.equal(snapshotsSteps("each-step"), true);
  assert.equal(snapshotsSteps("retain-on-failure"), true);
  assert.equal(snapshotsSteps("on-failure"), false);
  assert.equal(snapshotsSteps("off"), false);
});
