import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setActiveProject } from "../config/config.js";
import {
  browserLaunchEnv,
  browserLaunchFlag,
  ensureBrowserProfile,
  workerProfileDir,
} from "./launch-flags.js";

test("firefox starts on about:blank, not its privileged home page", () => {
  assert.deepEqual(
    browserLaunchFlag("firefox", {
      port: 9300,
      profileDir: "/tmp/profile",
      headless: true,
    }),
    [
      "--no-sandbox",
      "--no-remote",
      "--headless",
      "--remote-debugging-port=9300",
      "--profile",
      "/tmp/profile",
      "about:blank",
    ],
  );
});

test("the firefox profile is written with a blank start page, and an outdated one is rewritten", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-profile-"));
  try {
    const userJs = path.join(dir, "firefox", "user.js");
    ensureBrowserProfile("firefox", userJs);
    const written = readFileSync(userJs, "utf8");
    assert.match(written, /user_pref\("browser\.startup\.page", 0\);/);
    assert.match(
      written,
      /user_pref\("browser\.startup\.homepage", "about:blank"\);/,
    );
    assert.match(
      written,
      /user_pref\("browser\.newtabpage\.enabled", false\);/,
    );

    writeFileSync(userJs, 'user_pref("devtools.chrome.enabled", true);');
    ensureBrowserProfile("firefox", userJs);
    assert.equal(readFileSync(userJs, "utf8"), written);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("firefox may open a profile a newer Firefox used", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-appdata-"));
  try {
    const env = browserLaunchEnv("firefox", dir);
    assert.equal(env.MOZ_ALLOW_DOWNGRADE, "1");
    assert.equal(env.MOZ_APP_DATA, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("worker 0 keeps the browser's profile folder, the others get their own", () => {
  setActiveProject({ dir: "/proj", dataDir: "/data" });
  try {
    assert.equal(workerProfileDir("firefox", 0), "/data/profiles/firefox");
    assert.equal(workerProfileDir("firefox", 2), "/data/profiles/firefox-w2");
    assert.equal(workerProfileDir("chrome", 1), "/data/profiles/chrome-w1");
  } finally {
    setActiveProject(undefined);
  }
});

test("firefox sends everything through SAMURAI_FIREFOX_PROXY, localhost included, and forgets it when unset", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-proxy-prefs-"));
  const userJs = path.join(dir, "user.js");
  const before = process.env.SAMURAI_FIREFOX_PROXY;
  try {
    process.env.SAMURAI_FIREFOX_PROXY = "http://127.0.0.1:41237";
    ensureBrowserProfile("firefox", userJs);
    const on = readFileSync(userJs, "utf8");
    assert.match(on, /user_pref\("network\.proxy\.type", 1\);/);
    assert.match(on, /user_pref\("network\.proxy\.http", "127\.0\.0\.1"\);/);
    assert.match(on, /user_pref\("network\.proxy\.ssl_port", 41237\);/);
    assert.match(on, /user_pref\("network\.proxy\.no_proxies_on", ""\);/);
    assert.match(
      on,
      /user_pref\("network\.proxy\.allow_hijacking_localhost", true\);/,
    );

    delete process.env.SAMURAI_FIREFOX_PROXY;
    ensureBrowserProfile("firefox", userJs);
    const off = readFileSync(userJs, "utf8");
    assert.match(off, /user_pref\("network\.proxy\.type", 5\);/);
    assert.match(
      off,
      /user_pref\("network\.proxy\.allow_hijacking_localhost", false\);/,
    );
  } finally {
    if (before === undefined) delete process.env.SAMURAI_FIREFOX_PROXY;
    else process.env.SAMURAI_FIREFOX_PROXY = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
