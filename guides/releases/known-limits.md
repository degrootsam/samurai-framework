---
title: "Known limits"
description: "What the framework cannot do yet"
---

What the framework does not do yet. The recorder has [limits of its own](/framework/write-tests/recorder/#limits).

## Running tests

- **Report formats.** Only `result/report.json` and the console output; no HTML or JUnit report.
- **Tags.** Tests can be selected by file and by name, but not by tag.
- **Failure artefacts.** A failed test keeps a [DOM snapshot](/framework/run-tests/reports/#dom-snapshots) of its page; no automatic screenshot, video or trace. The snapshot is of the moment the test failed (and, with `retain-on-failure` or `each-step`, after each step), and leaves out iframes of other origins, closed shadow roots, images from other origins and fonts. The page as the failing step found it (`"when": "before"`) is kept only with `retain-on-failure` or `each-step`. A step that never uses the page has no time and no snapshot of its own in the result.
- **Config loading.** `samurai.config.ts` is read from the working directory only; no `--config` flag.
- **Fixtures made in the app.** The `network` and `auth` kinds run; `api-seed` and `auth` with `method: "api"` do not yet. The login test of an `auth` fixture gets the built-in fixtures only, and its hooks do not run. A `network` fixture that replays a HAR file matches requests by method and URL only, not by their body: two POSTs to the same URL get the file's answers in turn.

## Pages, elements and browsers

- **Browsers.** Firefox and Chrome launch. Safari and Edge do not.
- **Locators.** The test-id attribute is fixed to `data-testid`. Open shadow roots are searched and iframes are reached with `frameLocator`; an XPath does not cross a shadow root, a closed shadow root cannot be reached, and accessible names do not follow `slot` content. The recorder does not record inside iframes yet.
- **Actions.** No scrolling helpers (`scrollIntoViewIfNeeded`) and no multi-touch gestures. `fill` replaces the whole value; to append, use `pressSequentially`. Firefox drops HTML5 drags with synthetic events (see [Drag and drop](/framework/write-tests/act/#drag-and-drop)).
- **Assertions.** No screenshot comparison (`toHaveScreenshot`).
- **Windows and tabs.** No `popup` event or API for tabs and windows the page opens itself; open extra pages with `context.newPage()`.
- **HTTP authentication.** Basic-auth challenges cannot be answered.
- **Permissions.** Firefox has no `clipboard-read` and `clipboard-write` permissions: `use.permissions` skips them with a warning. Geolocation granted without a `use.geolocation` location gives no position: Firefox answers with an error, Chrome never answers.
- **Not planned.** `webExtension.*` commands and `session.end` as public API, and WebKit (Safari has no WebDriver BiDi).

## Next to Playwright

What Playwright has and this framework lacks:

- **Page and locator reads.** `evaluateHandle`, and a public export of `ScriptError`, `ElementHandle` and `RemoteObject`, which `evaluate` raises and returns.
- **More matchers.** `toHaveScreenshot`, `expect(promise).rejects`, `expect.not.*`, the `useInnerText` option of the text matchers.
- **Waiting and input.** A fake clock.
- **Runner and config.** More reporters. A `projects` matrix is not planned: a group with its own `use` and `browsers` does the job (see [Come from Playwright](/framework/get-started/from-playwright/)).
