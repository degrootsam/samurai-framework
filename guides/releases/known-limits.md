---
title: "Known limits"
description: "What the framework does not do yet"
---

What the framework doesn't do yet. The recorder has [limits of its own](/framework/write-tests/recorder/#limits).

## Running tests

- **Report formats.** Only `result/report.json` and the console. No HTML or JUnit report.
- **Tags.** Select tests by file and name, not by tag.
- **Failure artefacts.** A failed test keeps a [DOM snapshot](/framework/run-tests/reports/#dom-snapshots), but no screenshot, video or trace. Other sites' iframes, images and fonts aren't in the snapshot.
- **Config.** `samurai.config.ts` is read from the working folder only; there's no `--config` flag.
- **Fixtures made in the app.** `api-seed` and logging in by API request aren't supported yet. A HAR replay matches requests by method and URL, not by body.

## Pages, elements and browsers

- **Browsers.** Firefox and Chrome. Not Safari or Edge.
- **Locators.** The test id attribute is always `data-testid`. Closed shadow roots can't be reached, and XPath doesn't enter shadow roots.
- **Actions.** No scrolling helpers and no multi-touch gestures. To append to a field, use `pressSequentially`. On Firefox, HTML5 drag and drop is simulated (see [Drag and drop](/framework/write-tests/act/#drag-and-drop)).
- **Checks.** No screenshot comparison.
- **Tabs.** Tabs and pop-ups the page opens itself can't be followed yet. Open extra pages with `context.newPage()`.
- **HTTP authentication.** Basic-auth prompts can't be answered.
- **Permissions.** Firefox has no clipboard permissions. Geolocation needs a location set.
- **Secrets.** Screenshots aren't masked.

## Next to Playwright

What Playwright has and SAMURAI lacks:

- `evaluateHandle`.
- `toHaveScreenshot`, `expect(promise).rejects`, `expect.not.*`.
- A fake clock.
- More reporters.

A `projects` matrix isn't planned: a group with its own `use` and `browsers` does the job (see [Come from Playwright](/framework/get-started/from-playwright/)).
