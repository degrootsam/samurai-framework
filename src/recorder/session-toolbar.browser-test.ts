import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type Page from "../browser/page.js";
import { callFunction } from "../script/call-function.js";
import type { BiDiConnector } from "../transport/bidi-connection.js";
import { OPTIONS, PAGE, pause, project } from "../testing/session-setup.js";
import { recordSpec } from "./session.js";
import { LOGIN_TEXT } from "./toolbar/login-text.js";
import { waitFor } from "./toolbar/recorder-toolbar-fixture.js";
import type { LoginCheck } from "./toolbar/types.js";

test(
  "recordSpec resolves when the toolbar's Stop is pressed, and reports its status",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const statuses: { state: string; toolbar: boolean }[] = [];
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/stop.spec.ts",
      create: "stops",
      url: PAGE,
      headless: true,
      port: 9245,
      onStatus: (status) => statuses.push(status),
      onStarted: async ({ page }) => {
        await page.getByLabel("Name").fill("Sam");
        await pause(1500);
        const press = (action: string) =>
          callFunction(
            (page as unknown as { biDiConnector: BiDiConnector }).biDiConnector,
            page.contextId,
            `() => globalThis[Symbol.for("samurai.toolbar")].press(${JSON.stringify(action)})`,
            [],
            { sandbox: "samurai-toolbar" },
          );
        await press("pause");
        await pause(300);
        await press("resume");
        await pause(300);
        await press("stop");
      },
    });
    assert.equal(result.test, "stops");
    assert.deepEqual(statuses, [
      { state: "recording", toolbar: true },
      { state: "paused", toolbar: true },
      { state: "recording", toolbar: true },
    ]);
  },
);

test(
  "recordSpec lists a secret added from the panel in the result",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const press = (
      page: Page,
      fn: string,
      ...args: unknown[]
    ): Promise<unknown> =>
      callFunction(
        (page as unknown as { biDiConnector: BiDiConnector }).biDiConnector,
        page.contextId,
        fn,
        args as never[],
        { sandbox: "samurai-toolbar" },
      );
    const HOOK = `globalThis[Symbol.for("samurai.toolbar")]`;
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/added.spec.ts",
      create: "adds a secret",
      url: PAGE,
      headless: true,
      port: 9245,
      onStarted: async ({ page }) => {
        await pause(1500);
        await callFunction(
          (page as unknown as { biDiConnector: BiDiConnector }).biDiConnector,
          page.contextId,
          `() => document.getElementById("n").focus()`,
          [],
        );
        await press(page, `() => ${HOOK}.press("insert")`);
        await press(
          page,
          `() => ${HOOK}.press("insert-new", { kind: "secret" })`,
        );
        for (const [field, value] of [
          ["name", "API_KEY"],
          ["value", "s3cret"],
        ] as const) {
          await press(
            page,
            `(field, value) => {
              const el = ${HOOK}.root.querySelector('[data-field="' + field + '"]');
              el.value = value;
              el.dispatchEvent(new Event("input", { bubbles: true }));
            }`,
            field,
            value,
          );
        }
        await press(page, `() => ${HOOK}.press("new-save")`);
        await pause(1000);
        await press(page, `() => ${HOOK}.press("stop")`);
      },
    });
    assert.ok(result.secrets.includes("API_KEY"));
    assert.ok(
      !result.unsetSecrets.includes("API_KEY"),
      "a secret added from the toolbar has a value",
    );
    assert.match(
      readFileSync(path.join(dir, ".env.default"), "utf8"),
      /API_KEY/,
    );
  },
);

test(
  "recordSpec stores uploads in filesDir and reports files, missing files and git warnings",
  OPTIONS,
  async () => {
    const { dir, config } = project({ filesDir: "data/uploads" });
    writeFileSync(path.join(dir, ".gitignore"), "data/uploads/\n");
    const big = path.join(dir, "big.bin");
    writeFileSync(big, Buffer.alloc(50 * 1024 * 1024 + 1));
    const small = path.join(dir, "small.txt");
    writeFileSync(small, "s");
    const warned: string[] = [];
    const controller = new AbortController();
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/up.spec.ts",
      create: "uploads",
      url: `data:text/html,<input type="file" aria-label="Doc" multiple>`,
      headless: true,
      port: 9265,
      signal: controller.signal,
      onMissingFile: (_file, text) => warned.push(text),
      onStarted: async ({ page }) => {
        await page.getByLabel("Doc").setInputFiles([small, big]);
        await pause(1500);
        controller.abort();
      },
    });
    assert.deepEqual(result.files, ["data/uploads/small.txt"]);
    assert.deepEqual(
      result.missingFiles.map((f) => f.path),
      ["data/uploads/big.bin"],
    );
    assert.equal(result.filesIgnored, true);
    assert.equal(result.filesFolder, "data/uploads");
    assert.equal(result.firstFiles, true);
    assert.deepEqual(warned, [
      "big.bin is 50 MB. Files over 50 MB aren’t saved: add it to data/uploads/ yourself, or use a generated file.",
    ]);
    assert.match(
      readFileSync(path.join(dir, "tests/up.spec.ts"), "utf8"),
      /setInputFiles\(\["data\/uploads\/small\.txt", "data\/uploads\/big\.bin"\]\)/,
    );
  },
);

test("recordSpec records no upload while paused", OPTIONS, async () => {
  const { dir, config } = project();
  const file = path.join(dir, "p.txt");
  writeFileSync(file, "p");
  const controller = new AbortController();
  const result = await recordSpec({
    projectDir: dir,
    config,
    dataDir: path.join(dir, "data"),
    file: "tests/p.spec.ts",
    create: "paused",
    url: `data:text/html,<input type="file" aria-label="Doc">`,
    headless: true,
    port: 9266,
    signal: controller.signal,
    onStarted: async ({ page }) => {
      const { biDiConnector, contextId } = page as unknown as {
        biDiConnector: BiDiConnector;
        contextId: string;
      };
      await pause(1000);
      await callFunction(
        biDiConnector,
        contextId,
        `() => globalThis[Symbol.for("samurai.toolbar")].press("pause")`,
        [],
        { sandbox: "samurai-toolbar" },
      );
      await pause(500);
      await page.getByLabel("Doc").setInputFiles(file);
      await pause(800);
      controller.abort();
    },
  });
  assert.deepEqual(result.files, []);
  assert.ok(!existsSync(path.join(dir, "files")));
});

test(
  "recordSpec with loginCheck: Pick login check records a Visible check and reports its locator",
  OPTIONS,
  async () => {
    const { dir, config } = project();
    const checks: LoginCheck[] = [];
    const HOOK = `globalThis[Symbol.for("samurai.toolbar")]`;
    const LOCATOR = `getByRole("button", { name: "Log out" })`;
    const seen: Record<string, string> = {};
    const result = await recordSpec({
      projectDir: dir,
      config,
      dataDir: path.join(dir, "data"),
      file: "tests/login.spec.ts",
      create: "Log in",
      url: `data:text/html,<h1>My account</h1><button>Log out</button>`,
      headless: true,
      port: 9245,
      loginCheck: { fixtureLabel: "Logged-in customer" },
      onLoginCheck: (check) => checks.push(check),
      onStarted: async ({ page }) => {
        const run = <T>(fn: string, ...args: unknown[]) =>
          callFunction<T>(
            (page as unknown as { biDiConnector: BiDiConnector }).biDiConnector,
            page.contextId,
            fn,
            args as never[],
            { sandbox: "samurai-toolbar" },
          );
        const press = (action: string) =>
          run(`(action) => { ${HOOK}.press(action); }`, action);
        const pickButton = () =>
          run(
            `() => { ${HOOK}.press("pick", { target: document.querySelector("button") }); }`,
          );
        const text = (selector: string) =>
          run<string | null>(
            `(selector) => { const el = ${HOOK}.root.querySelector(selector); return el && !el.hidden ? el.textContent : null; }`,
            selector,
          );
        const barReads = (wanted: string) =>
          waitFor(async () => (await text(".hintbar")) === wanted, wanted);
        await waitFor(() => run<boolean>(`() => Boolean(${HOOK})`), "toolbar");

        await barReads(
          LOGIN_TEXT.recording[0] +
            "Logged-in customer" +
            LOGIN_TEXT.recording[1] +
            LOGIN_TEXT.pick,
        );
        await press("login-pick");
        await barReads(LOGIN_TEXT.picking + " " + LOGIN_TEXT.cancels);
        // Hovering an element shows its label
        await run(
          `() => document.querySelector("h1").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, composed: true }))`,
        );
        seen.tag = (await text(".tag")) ?? "";
        // Esc cancels
        await press("escape");
        assert.equal(await run<boolean>(`() => ${HOOK}.picking()`), false);
        await barReads(
          LOGIN_TEXT.recording[0] +
            "Logged-in customer" +
            LOGIN_TEXT.recording[1] +
            LOGIN_TEXT.pick,
        );

        // The recorder's answers to the view: held back, or turned into a failure, on demand
        await run(`() => {
          const hook = ${HOOK};
          const real = hook.reply;
          globalThis.held = [];
          globalThis.mode = null;
          hook.reply = (id, result) => {
            if (globalThis.mode === "hold") globalThis.held.push([id, result]);
            else if (globalThis.mode === "fail") real(id, { ok: false, error: "no locator" });
            else real(id, result);
          };
          globalThis.release = () => { for (const [id, result] of globalThis.held.splice(0)) real(id, result); };
        }`);
        const mode = (value: string | null) =>
          run(`(value) => { globalThis.mode = value; }`, value);

        // No locator found: the error, and picking stays on
        await mode("fail");
        await press("login-pick");
        await pickButton();
        seen.notFound = await waitFor(
          async () => (await text(".lerr")) ?? undefined,
          "the not-found error",
        );
        assert.equal(await run<boolean>(`() => ${HOOK}.picking()`), true);
        assert.equal(await text(".panel button"), null);

        // While the locator is found; then the question. Pick another picks again
        await mode("hold");
        await pickButton();
        seen.finding = await waitFor(
          async () => (await text(".lwait")) ?? undefined,
          "the finding line",
        );
        await waitFor(
          () => run<boolean>(`() => globalThis.held.length === 1`),
          "the held answer",
        );
        await mode(null);
        await run(`() => globalThis.release()`);
        seen.locator = await waitFor(
          async () => (await text(".login-locator")) ?? undefined,
          "the question's locator",
        );
        seen.question = (await text(".panel .lqq")) ?? "";
        await press("login-another");
        assert.equal(await run<boolean>(`() => ${HOOK}.picking()`), true);
        assert.equal(await text(".panel"), null);

        await pickButton();
        await waitFor(
          async () => (await text(".login-locator")) ?? undefined,
          "the question again",
        );
        await press("login-use");
        await barReads(
          LOGIN_TEXT.picked[0] +
            `button "Log out"` +
            LOGIN_TEXT.visible +
            LOGIN_TEXT.picked[1] +
            LOGIN_TEXT.change,
        );
        await press("stop");
      },
    });
    assert.equal(seen.tag, `heading "My account"`);
    assert.equal(seen.locator, LOCATOR);
    assert.equal(seen.notFound, LOGIN_TEXT.notFound);
    assert.equal(
      seen.finding,
      LOGIN_TEXT.finding[0] + `button "Log out"` + LOGIN_TEXT.finding[1],
    );
    assert.equal(
      seen.question,
      LOGIN_TEXT.question[0] + `button "Log out"` + LOGIN_TEXT.question[1],
    );
    assert.deepEqual(checks, [{ locator: LOCATOR, label: `button "Log out"` }]);
    // The Assert panel's Visible step, with the locator's fallbacks
    const expects = readFileSync(result.file, "utf8")
      .split("\n")
      .filter((line) => line.includes("await expect("))
      .map((line) => line.trim());
    assert.equal(expects.length, 1);
    assert.ok(expects[0]!.startsWith(`await expect(page.${LOCATOR}`));
    assert.ok(expects[0]!.endsWith(").toBeVisible();"));
  },
);
