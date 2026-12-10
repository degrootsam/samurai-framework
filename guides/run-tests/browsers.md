---
title: "Browsers"
description: "Firefox and Chrome: install them, choose them, run headless, and what each supports"
---

Tests run in Firefox, Chrome or both. The framework downloads the browsers itself, so every computer tests with the same version.

## Install the browsers

The framework runs a build it downloaded itself, so every machine tests with the same browser. Launching never downloads and never uses the browser installed on the computer.

These builds are pinned by this framework version:

| Browser            | Build                            |
| ------------------ | -------------------------------- |
| Firefox            | Firefox 158.0                    |
| Chrome for Testing | Chrome for Testing 155.0.8059.79 |

Download them once per machine:

```sh
npx samurai install                    # the browsers of your config
npx samurai browsers                   # what is installed
```

Builds go in a per-user cache folder, shared by all projects:

| OS      | Folder                                                               |
| ------- | -------------------------------------------------------------------- |
| macOS   | `~/Library/Caches/samurai/browsers`                                  |
| Linux   | `$XDG_CACHE_HOME/samurai/browsers`, else `~/.cache/samurai/browsers` |
| Windows | `%LOCALAPPDATA%\samurai\browsers`                                    |

`SAMURAI_BROWSERS_PATH` replaces the folder. A download goes into a temporary `.staging-…` folder inside it and moves into place once complete, so a download that was interrupted leaves nothing behind that counts, and two installs at once (the app and the CLI, two CI jobs) do not break each other. Staging folders a killed download left behind are removed after a day.

`SAMURAI_BROWSERS_BASE_URL` is for tests only: it points the downloads at another server, and nothing checks what that server sends. `samurai browsers install` prints `Downloading from <url>` when it is set.

The first start of a freshly downloaded build can be slow (macOS checks the new app). `samurai run` and `samurai record` therefore start a new build once, headless, before the first test or recording, and remember that in the build folder. If the browser still takes more than two minutes to start, the launch stops with `Firefox 158.0 did not finish starting within 120s. The first start after an install can be slow; run again.`

## Choose the browsers

`browsers` lists the browsers the tests run in. Every selected test runs once in each, one browser after the other, so `browsers: ["firefox", "chrome"]` doubles the run and gives each test a result per browser.

```ts
export default defineConfig({
  browsers: ["firefox"], // the default
  groups: [
    { name: "smoke", src: "./src/smoke" }, // the project's browsers
    {
      name: "cross-browser",
      src: "./src/checkout",
      browsers: ["firefox", "chrome"],
    },
  ],
});
```

The first that is set wins:

1. the command line (`--browser`, repeatable)
2. the group being run (`groups[].browsers`), which replaces the project's list
3. the project (`browsers`)
4. `["firefox"]`

Names are `firefox` or `chrome`, each at most once, and a list is not empty; anything else is an error that names the key (`Unknown browser "edge" in browsers. Choose firefox or chrome.`). The old `browser` key is rejected, not ignored: `"browser" was replaced by "browsers": use browsers: ["chrome"]`. A browser that is not installed stops the run before any test starts, for every browser of the run. A test can read the browser it runs in with the [`browserName` fixture](/framework/write-tests/fixtures/#fixtures).

## Headless

Whether the browser runs without a window. The first that is set wins:

1. the command line (`--headless` or `--no-headless`) or the `headless` option of `runTests` / `recordSpec`
2. the environment's `headless`
3. `use.headless`
4. the `CI` environment variable: set (and not empty, `0` or `false`) means headless, which is what GitHub Actions and most CI systems provide
5. otherwise a window

This applies to running tests and flows. **Recording ignores all of it and always opens a window** (see [Command line](/framework/reference/cli/)).

So a CI pipeline needs no flag, and a `ci` environment or `use.headless` makes it explicit:

```ts
export default defineConfig({
  use: { headless: false }, // a window on your machine
  environments: { ci: { headless: true } }, // `samurai run --env ci`
});
```

## Use a browser of your own

By default a launch uses the build `samurai browsers install` downloaded. To use a browser of your own, give its path:

```ts
export default defineConfig({
  browserPaths: { firefox: "/opt/firefox/firefox" },
});
```

Keys are `firefox` and `chrome`; Chrome also needs its chromedriver, which `samurai browsers install chrome` downloads with it (`SAMURAI_CHROMEDRIVER_PATH` replaces it). A relative path is relative to the project folder. The path must exist, or the launch fails. `SAMURAI_FIREFOX_PATH` and `SAMURAI_CHROME_PATH` win over this key.

A run picks its browsers from `--browser`, the group being run, the config's `browsers` and then Firefox (see [Choose the browsers](#choose-the-browsers)). A launch picks the executable of a browser in this order:

1. `SAMURAI_FIREFOX_PATH` (or `SAMURAI_CHROME_PATH`), a path to the executable.
2. `browserPaths` in `samurai.config.ts` .
3. The pinned build in the cache.

A path set in 1 or 2 must exist; otherwise the launch stops with `SAMURAI_FIREFOX_PATH points to a missing file: <path>` or `browserPaths.firefox in samurai.config.ts points to a missing file: <path>`. When there is no such path and the pinned build is not installed, you get:

```text
Firefox 158.0 is not installed. Run: samurai browsers install firefox
```

A run with no tests to run does not need a browser.

## Chrome

Put `"chrome"` in `browsers` in `samurai.config.ts` (`browsers: ["chrome"]`, or `["firefox", "chrome"]` to run every test in both; see [Choose the browsers](#choose-the-browsers)), or pass `--browser chrome`, to run, record and replay on Chrome. Chrome has no BiDi endpoint of its own, so the framework starts the `chromedriver` that comes with the pinned Chrome (`samurai browsers install chrome` downloads both), asks it for a session with a BiDi socket, and connects to that. Everything above the connection is the same as on Firefox; the differences you can notice:

- Headless Chrome hides its scrollbars, so the viewport is the size you asked for. Headed Chrome keeps them.
- `port` is ignored: chromedriver picks the port.
- `hasTouch` and `javaScriptEnabled` work at run time on Chrome (`page.use()`) and throw `UseUnsupportedError` on Firefox. The `use` options `hasTouch` and `isMobile` are Chrome only too, see [Use options per browser](#use-options-per-browser).
- A download that finishes under a name that is taken is saved as `name(1).ext`, as on Firefox.
- `SAMURAI_CHROMEDRIVER_PATH` points a launch at another chromedriver. It must match the major version of the Chrome it starts; with `SAMURAI_CHROME_PATH` or `browserPaths.chrome` set to a different Chrome, set this too.
- `SAMURAI_CHROME_SANDBOX=1` starts Chrome with its own sandbox on. By default the framework passes `--no-sandbox`, because Chrome refuses to start sandboxed as root and in containers without user namespaces. Set it where Chrome can use its sandbox (a normal user on a normal machine): the browser then has a second wall around it when a page is not trusted. If Chrome then fails to start, unset it.
- A Chrome that is still running on the project's profile (`browsers/profiles/chrome`, for instance left by a killed run) stops the next launch at once with `Chrome is already running on the profile … (process <pid>)`; close it or end that process. The check reads Chrome's `SingletonLock` link, so it works on Linux and macOS; on Windows the launch still waits for the start timeout.

## Use options per browser

How each [`use` option](/framework/write-tests/fixtures/#use-options) reaches the browser, found by trying each command on Firefox 158 and Chrome 155:

| Option                                            | Firefox 158                                                                                                                                                | Chrome 155                                                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `locale`, `timezone`, `userAgent`                 | BiDi `emulation.setLocaleOverride`, `setTimezoneOverride`, `setUserAgentOverride`                                                                          | the same                                                                                                                        |
| `geolocation`, `offline`, `orientation`, `screen` | BiDi `emulation.setGeolocationOverride`, `setNetworkConditions`, `setScreenOrientationOverride`, `setScreenSettingsOverride`                               | the same                                                                                                                        |
| `extraHTTPHeaders`                                | BiDi `network.setExtraHeaders`                                                                                                                             | the same                                                                                                                        |
| `acceptInsecureCerts`                             | session capability                                                                                                                                         | session capability                                                                                                              |
| `storageState`                                    | BiDi `storage.setCookie`, local storage through a scratch tab                                                                                              | the same                                                                                                                        |
| `javaScriptEnabled`                               | profile pref `javascript.enabled`, set when the browser starts (BiDi has no command)                                                                       | BiDi `emulation.setScriptingEnabled`                                                                                            |
| `colorScheme`                                     | profile pref `layout.css.prefers-color-scheme.content-override`, set when the browser starts (`emulation.setForcedColorsModeThemeOverride` does not exist) | CDP `Emulation.setEmulatedMedia` through `goog:cdp`, per page (`emulation.setForcedColorsModeThemeOverride` is not implemented) |
| `hasTouch`                                        | not supported: ignored with a one-time warning, fixture `false`                                                                                            | BiDi `emulation.setTouchOverride`                                                                                               |
| `isMobile`                                        | not supported: ignored with a one-time warning, fixture `false`                                                                                            | CDP `Emulation.setDeviceMetricsOverride` with `mobile: true` through `goog:cdp`, per page                                       |

Things to know:

- The Firefox profile prefs are written to the profile on every launch (with Firefox's own values when nothing is chosen), so a test with `javaScriptEnabled: false` does not leak into the next run. They are browser-wide, which is fine as each test has its own browser.
- Chrome's phone layout is per page: the framework sets it on the test's page and on every page opened through it. A page that opens in another way (a popup the page itself opens, a cross-site iframe in its own process) does not get it. `page.setViewport` keeps the phone layout, because the framework sizes such a page through CDP.
- `acceptInsecureCerts` is fixed when the browser starts, so it is the same for the whole test.

## Launch a browser from a script

A run launches the browser for you. To control it yourself, launch it directly:

```ts
import { Browser } from "@revektory/samurai-framework/browser";

const { browser, page } = await Browser.launch("firefox", {
  port: 9222,
  headless: true,
});
await page.goto("https://example.com");
await browser.close();
```

Launch options: `port` (remote debugging port, default 9222; Chrome picks its own and ignores it), `headless` (default `true`), `profileDir`. Pass `"chrome"` instead of `"firefox"` to launch Chrome. The browser must be installed by the framework or set on purpose; see [Install the browsers](#install-the-browsers).
