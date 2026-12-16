---
title: "Come from Playwright"
description: "Playwright's config, test API and locators mapped to SAMURAI, and what has no equivalent"
---

The test API is close to Playwright's, so most specs port with few edits. The big difference: there is no `projects` matrix. Each Playwright project becomes a [group](/framework/reference/configuration/#groups).

## Config

| Playwright                                                 | SAMURAI                                                                                                                                  |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `testDir`                                                  | `srcDir` (default `./src`). Specs are `*.spec.ts`                                                                                        |
| `projects`                                                 | `groups`, run with `--group <name>`. See [below](#projects-become-groups)                                                                |
| `use.browserName`, `devices[...]`                          | `browsers: ["chrome"]` on the group. No `devices` list: write the options out                                                            |
| `use.baseURL`                                              | `baseURL` at the top of the config, or per [environment](/framework/write-tests/environments/)                                           |
| `use.ignoreHTTPSErrors`                                    | `use.acceptInsecureCerts`                                                                                                                |
| `use.timezoneId`                                           | `use.timezone`                                                                                                                           |
| `use.viewport`, `locale`, `userAgent`                      | Same names. Default viewport 1280x720                                                                                                    |
| `use.isMobile`, `use.hasTouch`                             | Same names. Chrome only                                                                                                                  |
| `use.colorScheme`, `javaScriptEnabled`, `extraHTTPHeaders` | Same names                                                                                                                               |
| `use.storageState`                                         | Same, same file format                                                                                                                   |
| `use.headless`                                             | Same. Headless when `CI` is set. `--headless` / `--no-headless`                                                                          |
| `timeout`, `expect.timeout`                                | Same. Per environment too                                                                                                                |
| `workers`                                                  | Same (a number or `"50%"`)                                                                                                               |
| `fullyParallel`                                            | Same, but **on** by default. Set `false` for Playwright's behaviour. See [Fully parallel](/framework/run-tests/parallel/#fully-parallel) |
| `retries`, `forbidOnly`, `--shard=1/3`                     | Same                                                                                                                                     |
| `webServer`                                                | Same fields. See [Web server](/framework/reference/configuration/#web-server)                                                            |
| `globalSetup`, `globalTeardown`                            | Same. See [Global setup and teardown](/framework/reference/configuration/#global-setup-and-teardown)                                     |
| `--grep`                                                   | `--grep <text>`: a substring of the full title                                                                                           |
| `--project=name`                                           | `--group name`. Repeat for several                                                                                                       |
| `reporter`                                                 | None. See [What has no equivalent](#what-has-no-equivalent)                                                                              |

### Projects become groups

Each project becomes a group with the same name, its options in `use`, and `browsers` for the engine.

Playwright:

```ts
// playwright.config.ts
export default defineConfig({
  testDir: "./tests",
  use: { baseURL: "https://shop.test", ignoreHTTPSErrors: true },
  projects: [
    {
      name: "phone",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        timezone: "Europe/Amsterdam",
      },
    },
    {
      name: "desktop",
      use: {
        browserName: "firefox",
        viewport: { width: 1440, height: 900 },
        timezone: "Europe/Amsterdam",
      },
    },
  ],
});
```

SAMURAI:

```ts
// samurai.config.ts
import { defineConfig } from "@revektory/samurai-framework";

export default defineConfig({
  srcDir: "./tests",
  baseURL: "https://shop.test",
  use: { acceptInsecureCerts: true, timezone: "Europe/Amsterdam" }, // shared
  groups: [
    {
      name: "phone",
      browsers: ["chrome"],
      use: { viewport: { width: 390, height: 844 }, isMobile: true },
    },
    {
      name: "desktop",
      browsers: ["firefox"],
      use: { viewport: { width: 1440, height: 900 } },
    },
  ],
});
```

```sh
npx samurai run --group phone --group desktop
```

How groups differ:

- **Options layer.** Config `use`, then the group's, then `test.use()`. The inner one wins.
- **A group holds every spec** unless you narrow it with `testMatch` or `src`. A test can be in several groups, and runs once per group.
- **`testInfo.project.name`** is the group's name.
- **No `dependencies` or `teardown`.** Use `globalSetup`, or a [flow](/framework/run-tests/flows/) to order tests.
- **No `devices`.** Write out `viewport`, `userAgent`, `isMobile`, `hasTouch`.

## Test API

| Playwright                                                        | SAMURAI                                                                                                         |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `import { test, expect } from "@playwright/test"`                 | `import { test, expect } from "@revektory/samurai-framework"`                                                   |
| `test`, `describe`, hooks, `skip/fixme/fail/slow`, `step`, `only` | Same. See [Organise tests](/framework/write-tests/organise/)                                                    |
| `test.describe.serial`, `configure({ mode })`                     | Same. See [Serial mode](/framework/write-tests/organise/#serial-mode)                                           |
| `test.extend({ ... })`                                            | Same, test-scoped only: no worker or option fixtures. See [Fixtures](/framework/write-tests/fixtures/#fixtures) |
| `test.use({ ... })`                                               | Same, but not `viewport` or `baseURL`: put those in a group or the config                                       |
| `testInfo`, `test.info()`                                         | Same. See [Test info](/framework/write-tests/organise/#test-info)                                               |
| `request`, `page.request`                                         | Same. See [API requests](/framework/write-tests/api/)                                                           |
| `expect.poll`, `toPass`                                           | Same. See [Retrying](/framework/write-tests/check/#retrying-expectpoll-and-topass)                              |
| `page.setViewportSize`, `page.goto("/path")`                      | Same                                                                                                            |
| `page.route`, `waitForResponse`, `waitForRequest`                 | Same. See [Network](/framework/write-tests/network/)                                                            |

## Locators

Most port unchanged. Watch for:

- **`exact` is `true` by default.** `getByText("Save")` doesn't match "Save draft". Add `exact: false` where you relied on the loose match. See [Find elements](/framework/write-tests/find/#exact-or-loose).
- **Strict mode is opt-in.** Several matches use the first one, unless you set `use: { strictSelectors: true }`. Turn it on while porting to find ambiguous locators. See [Strict mode](/framework/write-tests/find/#strict-mode).
- **Reads don't wait.** `textContent()` of a missing element returns `null`. Use `expect(locator)` where Playwright's read would have waited.

## What has no equivalent

- **WebKit.** Only Firefox and Chrome.
- **Trace viewer, video, HAR recording.** A failed test has its error, console log, steps and a [DOM snapshot](/framework/run-tests/reports/#dom-snapshots).
- **Visual and aria snapshots.** No `toHaveScreenshot` or `toMatchAriaSnapshot`.
- **Reporters.** No HTML or GitHub reporter. You get console output, `result/report.json` and `--json` events. See [Reports](/framework/run-tests/reports/).
- **Fake clock.** No `page.clock`.
- **Worker-scoped fixtures.** Share expensive setup with `beforeAll`.
- **Component testing, UI mode, codegen.** Use the [recorder](/framework/write-tests/recorder/) instead.

More in [Known limits](/framework/releases/known-limits/).
