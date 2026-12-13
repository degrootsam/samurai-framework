import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { SamuraiTestConfig } from "../types/config.js";
import { withProject } from "../runner/project.js";
import { recordingUse } from "./session-browser.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

const config: SamuraiTestConfig = {
  use: { locale: "nl-NL", timezone: "Europe/Amsterdam", colorScheme: "dark" },
  environments: {
    local: {},
    staging: {
      use: { timezone: "UTC", geolocation: { latitude: 1, longitude: 2 } },
    },
  },
};

/** A project with one spec whose test `uses` its own options, and the `use` a recording in it gets */
async function useIn(
  spec: string,
  test: string | undefined,
  environment = "local",
) {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-recording-use-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  mkdirSync(path.join(dir, "specs"));
  const file = path.join(dir, "specs/a.spec.ts");
  writeFileSync(file, `import { test } from ${API};\n${spec}`);
  return withProject({ projectDir: dir, config, environment }, () =>
    recordingUse(test === undefined ? undefined : { file, name: test }),
  );
}

const SPEC = `
test.use({ locale: "de-DE" });
test.describe("shop", () => {
  test.use({ colorScheme: "light" });
  test("pays", async ({ page }) => {});
});
`;

test("a recording of an existing test gets config, environment and its test.use() options", async () => {
  assert.deepEqual(await useIn(SPEC, "shop > pays", "staging"), {
    locale: "de-DE",
    timezone: "UTC",
    colorScheme: "light",
    geolocation: { latitude: 1, longitude: 2 },
  });
});

test("a recording of a new test gets the config's and the environment's options", async () => {
  assert.deepEqual(await useIn(SPEC, undefined), {
    locale: "nl-NL",
    timezone: "Europe/Amsterdam",
    colorScheme: "dark",
  });
});

test("a spec that does not load, or lacks the test, records with the config's options", async () => {
  const expected = {
    locale: "nl-NL",
    timezone: "Europe/Amsterdam",
    colorScheme: "dark",
  };
  assert.deepEqual(await useIn(SPEC, "gone"), expected);
  assert.deepEqual(
    await useIn(`import "./missing.ts";\n${SPEC}`, "shop > pays"),
    expected,
  );
});
