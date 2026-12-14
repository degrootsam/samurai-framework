import assert from "node:assert/strict";
import { test } from "node:test";
import {
  domSnapshotSettings,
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
    /SAMURAI_DOM_SNAPSHOT must be "off" or "on-failure", got "always"/,
  );
});

test("domSnapshot must be a mode or an object with a mode and a mask", () => {
  validateDomSnapshotConfig({});
  validateDomSnapshotConfig({ domSnapshot: "off" });
  validateDomSnapshotConfig({ domSnapshot: { mask: [".iban"] } });
  assert.throws(
    () => validateDomSnapshotConfig({ domSnapshot: "always" } as never),
    /domSnapshot must be "off" or "on-failure", got "always"/,
  );
  assert.throws(
    () => validateDomSnapshotConfig({ domSnapshot: { mode: 1 } } as never),
    /domSnapshot\.mode must be "off" or "on-failure", got "1"/,
  );
  assert.throws(
    () =>
      validateDomSnapshotConfig({ domSnapshot: { mask: ".iban" } } as never),
    /domSnapshot\.mask must be a list of CSS selectors/,
  );
});
