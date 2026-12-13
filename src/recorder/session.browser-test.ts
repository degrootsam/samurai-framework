import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { MANAGED_BROWSERS } from "../browsers/pins.js";
import { statusOf } from "../browsers/store.js";
import { parseSpec } from "../steps/parse.js";
import { OPTIONS, PAGE, pause, project } from "../testing/session-setup.js";
import { ReplayError } from "../agent/replay.js";
import { recordSpec } from "./session.js";

test(
  "recordSpec creates the spec and test, writes steps as they happen and stops on abort",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const controller = new AbortController();
    const written: string[] = [];
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/signin.spec.ts",
      create: "signs in",
      url: PAGE,
      headless: true,
      port: 9271,
      signal: controller.signal,
      onEvent: (_event, source) => written.push(source),
      onStarted: async ({ page }) => {
        await page.getByLabel("Name").fill("Sam");
        await page.getByLabel("Secret").fill("hunter2");
        await page.getByText("Save").click();
        await pause(600);
        controller.abort();
      },
    });

    const file = path.join(dir, "tests/signin.spec.ts");
    const source = readFileSync(file, "utf8");
    assert.equal(result.file, file);
    assert.equal(result.test, "signs in");
    assert.match(
      source,
      /^import \{ expect, test \} from "@revektory\/samurai-framework";/,
    );
    assert.deepEqual(
      parseSpec(source)[0]!.steps.map(({ step }) => step.kind),
      ["goto", "fill", "fill", "click"],
    );
    assert.ok(!source.includes("hunter2"), "a password never reaches the file");
    assert.deepEqual(result.secrets, ["PW"]);
    assert.deepEqual(result.unsetSecrets, ["PW"], "PW has no value yet");
    assert.ok(written.length >= 4, "the file was updated while recording");
  },
);

test(
  "recordSpec appends to an existing test by default and from --at when asked",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const file = path.join(dir, "tests/a.spec.ts");
    const start = `import { test } from "@revektory/samurai-framework";\n\ntest("t", async ({ page }) => {\n  await page.goto("/one");\n  await page.waitForNetworkIdle();\n});\n`;
    mkdirSync(path.dirname(file), { recursive: true });
    const run = async (at?: number) => {
      writeFileSync(file, start);
      const controller = new AbortController();
      await recordSpec({
        projectDir: dir,
        config,
        dataDir: path.join(dir, "data"),
        file: "tests/a.spec.ts",
        ...(at !== undefined && { at }),
        url: PAGE,
        headless: true,
        port: 9272,
        signal: controller.signal,
        onStarted: async ({ page }) => {
          await page.getByText("Save").click();
          await pause(500);
          controller.abort();
        },
      });
      return parseSpec(readFileSync(file, "utf8"))[0]!.steps.map(
        ({ step }) => step.kind,
      );
    };
    assert.deepEqual(await run(), ["goto", "waitForNetworkIdle", "click"]);
    assert.deepEqual(await run(1), ["goto", "click", "waitForNetworkIdle"]);
  },
);

test(
  "recordSpec with replay plays the test's steps first and records after them",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const file = path.join(dir, "tests/c.spec.ts");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      `import { expect, test } from "@revektory/samurai-framework";\n\ntest("t", async ({ page }) => {\n  await page.goto(${JSON.stringify(PAGE)});\n  await page.getByLabel("Name").fill("Sam");\n  await expect(page.getByLabel("Name")).toHaveValue("Sam");\n});\n`,
    );
    const controller = new AbortController();
    const replayed: [number, number][] = [];
    let value: unknown;
    await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/c.spec.ts",
      replay: true,
      onReplay: (n, total) => replayed.push([n, total]),
      url: PAGE,
      headless: true,
      port: 9282,
      signal: controller.signal,
      onStarted: async ({ page }) => {
        value = await page.getByLabel("Name").inputValue();
        await page.getByText("Save").click();
        await pause(500);
        controller.abort();
      },
    });
    assert.equal(value, "Sam", "the page is where the replayed steps left it");
    assert.deepEqual(replayed, [
      [1, 3],
      [2, 3],
    ]);
    assert.deepEqual(
      parseSpec(readFileSync(file, "utf8"))[0]!.steps.map(
        ({ step }) => step.kind,
      ),
      ["goto", "fill", "expect", "click"],
    );
  },
);

test(
  "recordSpec with replay stops before recording when a step cannot be replayed",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const file = path.join(dir, "tests/d.spec.ts");
    mkdirSync(path.dirname(file), { recursive: true });
    const start = `import { test } from "@revektory/samurai-framework";\n\ntest("t", async ({ page }) => {\n  await page.goto(${JSON.stringify(PAGE)});\n  await page.evaluate(() => localStorage.clear());\n});\n`;
    writeFileSync(file, start);
    let started = false;
    await assert.rejects(
      recordSpec({
        projectDir: dir,
        config,
        dataDir: path.join(dir, "data"),
        file: "tests/d.spec.ts",
        replay: true,
        url: PAGE,
        headless: true,
        port: 9284,
        onStarted: () => {
          started = true;
        },
      }),
      (error: ReplayError) => error instanceof ReplayError && error.step === 2,
    );
    assert.equal(started, false);
    assert.equal(readFileSync(file, "utf8"), start, "nothing was written");
  },
);

test(
  "recordSpec with replay records from a step that did not replay when onReplayFailed resolves",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const file = path.join(dir, "tests/e.spec.ts");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      `import { test } from "@revektory/samurai-framework";\n\ntest("t", async ({ page }) => {\n  await page.goto(${JSON.stringify(PAGE)});\n  await page.evaluate(() => localStorage.clear());\n  await page.getByLabel("Name").fill("Sam");\n});\n`,
    );
    const controller = new AbortController();
    let failedAt: number | undefined;
    await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/e.spec.ts",
      replay: true,
      onReplayFailed: async (error) => {
        failedAt = error.step;
      },
      url: PAGE,
      headless: true,
      port: 9286,
      signal: controller.signal,
      onStarted: async ({ page }) => {
        await page.getByText("Save").click();
        await pause(500);
        controller.abort();
      },
    });
    assert.equal(failedAt, 2);
    assert.deepEqual(
      parseSpec(readFileSync(file, "utf8"))[0]!.steps.map(
        ({ step }) => step.kind,
      ),
      ["goto", "click", "custom", "fill"],
      "the new step goes before the one that did not replay",
    );
  },
);

test(
  "recordSpec refuses a missing file without --new, and does not create it",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    await assert.rejects(
      recordSpec({
        projectDir: dir,
        config,
        file: "tests/none.spec.ts",
        port: 9273,
      }),
      /does not exist/,
    );
    assert.equal(existsSync(path.join(dir, "tests/none.spec.ts")), false);
  },
);

test("recordSpec ends when the browser window is closed", OPTIONS, async () => {
  const { dir, config } = project();
  const result = await recordSpec({
    projectDir: dir,
    config,
    dataDir: path.join(dir, "data"),
    file: "tests/c.spec.ts",
    create: "closes",
    url: PAGE,
    headless: true,
    port: 9274,
    onStarted: async ({ page, browser }) => {
      await page.getByText("Save").click();
      await pause(500);
      void browser.close();
    },
  });
  assert.equal(result.test, "closes");
});

test(
  "recordSpec sends a first recording status right after it starts",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const statuses: { state: string; toolbar: boolean }[] = [];
    const controller = new AbortController();
    await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/first.spec.ts",
      create: "first status",
      url: PAGE,
      headless: true,
      port: 9246,
      signal: controller.signal,
      onStatus: (status) => statuses.push(status),
      onStarted: () => controller.abort(),
    });
    assert.deepEqual(statuses[0], { state: "recording", toolbar: true });
    assert.equal(statuses.length, 1);
  },
);

test(
  "a recording with nothing recorded returns every result field",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const controller = new AbortController();
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/empty.spec.ts",
      create: "nothing",
      url: PAGE,
      headless: true,
      port: 9247,
      signal: controller.signal,
      onStarted: () => controller.abort(),
    });
    assert.deepEqual(result.files, []);
    assert.deepEqual(result.missingFiles, []);
    assert.equal(result.filesIgnored, false);
    assert.equal(result.firstFiles, false);
    assert.deepEqual(result.secrets, []);
    assert.deepEqual(result.unsetSecrets, []);
    assert.equal(typeof result.filesFolder, "string");
  },
);

/** Decided once, before a test is registered (a registered test starts at once) */
const BOTH = MANAGED_BROWSERS.every(
  (name) => statusOf(name, { env: {} }).state === "installed",
)
  ? false
  : "Firefox and Chrome must both be installed";

const AGENT_PAGE = `data:text/html,<p id=ua></p><script>ua.textContent = navigator.userAgent</script>`;

async function recordedIn(options: { browser?: "firefox" | "chrome" }) {
  const { dir, config } = project({ browsers: ["chrome", "firefox"] });
  let agent = "";
  await recordSpec({
    projectDir: dir,
    config,
    dataDir: path.join(dir, "data"),
    file: "tests/which.spec.ts",
    create: "which",
    url: AGENT_PAGE,
    headless: true,
    port: 9275,
    ...options,
    onStarted: async ({ page, browser }) => {
      agent = (await page.getByCss("#ua").textContent()) ?? "";
      void browser.close();
    },
  });
  return agent;
}

test(
  "recordSpec records in the first browser of the project, or in the one it is told",
  { ...OPTIONS, skip: BOTH },
  async () => {
    assert.match(await recordedIn({}), /Chrome/);
    assert.match(await recordedIn({ browser: "firefox" }), /Firefox/);
  },
);

test(
  "recordSpec opens the browser with the use options a run of the test gets",
  OPTIONS,
  async () => {
    const { dir, config } = project({
      use: { timezone: "Asia/Tokyo", locale: "nl-NL" },
    });
    writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
    const file = path.join(dir, "tests/a.spec.ts");
    mkdirSync(path.dirname(file), { recursive: true });
    const api = JSON.stringify(path.resolve("src/api.ts"));
    writeFileSync(
      file,
      `import { test } from ${api};\n\ntest.use({ locale: "de-DE" });\n\ntest("t", async ({ page }) => {\n});\n`,
    );
    const controller = new AbortController();
    let seen: unknown;
    await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/a.spec.ts",
      url: PAGE,
      headless: true,
      port: 9276,
      signal: controller.signal,
      onStarted: async ({ page }) => {
        seen = await page.evaluate(
          "[Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language]",
        );
        controller.abort();
      },
    });
    assert.deepEqual(seen, ["Asia/Tokyo", "de-DE"]);
  },
);
