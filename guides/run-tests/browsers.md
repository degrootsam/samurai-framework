---
title: "Browsers"
description: "Firefox and Chrome: install them, choose them, run headless, and what each supports"
---

Tests run in Firefox, Chrome or both. SAMURAI downloads the browsers itself, so every computer tests with the same version.

## Install the browsers

This framework version uses:

| Browser            | Version       |
| ------------------ | ------------- |
| Firefox            | 158.0         |
| Chrome for Testing | 155.0.8059.79 |

Download them once per machine:

```sh
npx samurai install                    # the browsers of your config
npx samurai browsers                   # what is installed
```

They're shared by all your projects:

| OS      | Folder                              |
| ------- | ----------------------------------- |
| macOS   | `~/Library/Caches/samurai/browsers` |
| Linux   | `~/.cache/samurai/browsers`         |
| Windows | `%LOCALAPPDATA%\samurai\browsers`   |

Set `SAMURAI_BROWSERS_PATH` to use another folder. The browser you browse with is never used.

The first start after a download can be slow, especially on macOS.

## Choose the browsers

Every test runs once in each browser in `browsers`:

```ts
export default defineConfig({
  browsers: ["firefox"], // the default
  groups: [
    { name: "smoke", src: "./src/smoke" },
    {
      name: "cross-browser",
      src: "./src/checkout",
      browsers: ["firefox", "chrome"],
    },
  ],
});
```

The first that is set wins:

1. `--browser` on the command line (repeatable)
2. the group's `browsers`
3. the config's `browsers`
4. `["firefox"]`

A test can read its browser from the [`browserName` fixture](/framework/write-tests/fixtures/#fixtures).

## Headless

Whether the browser runs without a window. The first that is set wins:

1. `--headless` or `--no-headless`
2. the environment's `headless`
3. `use.headless`
4. headless when `CI` is set, as on most CI systems
5. otherwise a window

Recording always opens a window.

```ts
export default defineConfig({
  use: { headless: false }, // a window on your machine
  environments: { ci: { headless: true } }, // `samurai run --env ci`
});
```

## Use a browser of your own

Point to another browser:

```ts
export default defineConfig({
  browserPaths: { firefox: "/opt/firefox/firefox" },
});
```

Or set `SAMURAI_FIREFOX_PATH` or `SAMURAI_CHROME_PATH`, which win over the config. A missing browser stops the run with what to install:

```text
Firefox 158.0 is not installed. Run: samurai browsers install firefox
```

## Chrome

Add `"chrome"` to `browsers`, or pass `--browser chrome`. `samurai browsers install chrome` downloads everything it needs.

Differences from Firefox:

- `hasTouch` and `isMobile` work only on Chrome.
- `--port` is ignored.
- Set `SAMURAI_CHROME_SANDBOX=1` to run Chrome with its sandbox on, on a normal machine. It's off by default because containers and root can't use it.
- A Chrome left running on the project's profile stops the next run. Close it first.

## Use options per browser

| Option                                            | Firefox                | Chrome |
| ------------------------------------------------- | ---------------------- | ------ |
| `locale`, `timezone`, `userAgent`                 | yes                    | yes    |
| `geolocation`, `offline`, `orientation`, `screen` | yes                    | yes    |
| `extraHTTPHeaders`, `acceptInsecureCerts`         | yes                    | yes    |
| `storageState`, `colorScheme`                     | yes                    | yes    |
| `javaScriptEnabled`                               | yes, not during a test | yes    |
| `hasTouch`                                        | no                     | yes    |
| `isMobile`                                        | no                     | yes    |

An option Firefox doesn't support is skipped with a warning.

## Launch a browser from a script

```ts
import { Browser } from "@revektory/samurai-framework/browser";

const { browser, page } = await Browser.launch("firefox", { headless: true });
await page.goto("https://example.com");
await browser.close();
```

Options: `port`, `headless` (default `true`) and `profileDir`. Pass `"chrome"` for Chrome.
