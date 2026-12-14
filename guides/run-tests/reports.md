---
title: "Reports"
description: "The JSON report of a run, its events, screenshots and page logs"
---

Every run prints its results and writes a full report to `result/report.json`.

## What a run does

1. Reads `samurai.config.ts`, picks the [environment](/framework/write-tests/environments/), loads its secrets and registers them for masking.
2. Starts the config's [`webServer`](/framework/reference/configuration/#web-server) servers and runs [`globalSetup`](/framework/reference/configuration/#global-setup-and-teardown), when it has them.
3. Finds every `*.spec.ts` under `srcDir` (recursively) and imports each one, which registers its tests.
4. Runs the tests, once in each of the [`browsers`](/framework/run-tests/browsers/#choose-the-browsers) of the run (all tests in the first browser, then all in the second), several at a time when the run has more than one [worker](/framework/run-tests/parallel/#parallel-runs). For each test it launches a fresh browser, opens a page, runs the test function with the [fixtures](/framework/write-tests/fixtures/#fixtures), judges the page's log, and closes the browser.
5. Runs `globalTeardown`, stops the servers, prints each result as it finishes and a summary, writes `result/report.json` and exits with the run's status.

The browser window is visible unless you pass `--headless`, set `use.headless` in the config, or run on CI (the `CI` environment variable is set); see [Headless](/framework/run-tests/browsers/#headless). The browser's debugging port is 9223 unless you pass `--port`. `--grep <text>` runs only tests whose full name contains the text, `--group <name>` only the tests of a [group](/framework/reference/configuration/#groups), and `--file <spec>` (repeatable, relative to the working directory) only those spec files. The process exits with code 0 when every test passed, 1 otherwise and 2 for a usage or configuration error, so a CI job can gate on it.

`bun run dev` is the installed `samurai run` command, run from the sources; see [Command line](/framework/reference/cli/) for the output and `--json`. To run tests from your own code, see [Embedding in your own app](/framework/reference/embedding/).

## The report

`result/report.json`:

```json
{
  "duration": 5321.4,
  "startTime": 120.7,
  "status": "failed",
  "environment": "staging",
  "browsers": ["firefox"],
  "tests": [
    {
      "name": "Checkout > applies a coupon",
      "file": "/work/src/tests/checkout.spec.ts",
      "browser": "firefox",
      "startTime": 130.2,
      "duration": 2210.8,
      "status": "success"
    },
    {
      "name": "Checkout > rejects an expired coupon",
      "file": "/work/src/tests/checkout.spec.ts",
      "browser": "firefox",
      "startTime": 2350.1,
      "duration": 5004.3,
      "status": "failed",
      "type": "assertion",
      "message": "expect(locator).toHaveText\n  locator: testid=\"coupon-error\"\n  expected: \"Coupon expired\"\n  received: \"\"",
      "expected": "Coupon expired",
      "actual": "",
      "stack": "…",
      "logs": [
        {
          "level": "error",
          "type": "javascript",
          "text": "TypeError: x is undefined",
          "timestamp": 1760000000000
        }
      ]
    }
  ]
}
```

- Run `status` is `"success"` when no test failed, in any browser. Skipped tests do not count as failed (see [Skipped tests](#skipped-tests)).
- `browsers` on the summary lists the browsers the run used, in the order they ran. A test that ran in two browsers has two entries, each with its own `browser` (`"firefox"` or `"chrome"`), status and times: a result is per test and browser. All tests run in the first browser, then all in the second.
- A run of [groups](/framework/reference/configuration/#selecting-several-groups) (`--group`) gives each entry a `group` (the group's name), and a test that is in two selected groups has an entry per group (and per browser). Without `--group` the key is absent. The `test-start` and `test-end` events carry the same `group`.
- Times are milliseconds (`startTime` is relative to the process start).
- A failed test carries the error flat on its entry: `type` (`"error"`, `"assertion"` or `"timeout"`), `message`, `stack`, and for assertions `expected` and `actual`.
- A failing [hook](/framework/write-tests/fixtures/#hooks) fails the test it belongs to, with `<hook> hook failed: <message>` as the message (`beforeEach hook failed: …`, `afterEach hook failed: …`, `beforeAll hook failed: …`). The `type` is the one of what the hook threw, or `"error"` for a hook that ran out of time.
- With `SAMURAI_FAILURE_EVIDENCE=1` in the environment (or `=text`, without the pictures), a failed test has `evidence: { "page", "screenshot" }`: files in `result/failures/` with the page as text (secrets masked) and as a picture, from the moment it failed. `samurai mcp` turns it on.
- A failed test has `domSnapshots: [{ "when": "failure", "step", "path", "viewport", "scroll" }]`: its page as static HTML from the moment it failed, unless `domSnapshot` is `"off"`. With `domSnapshot: "retain-on-failure"` or `"each-step"` the list also has one entry per step, `"when": "after"`. See [DOM snapshots](#dom-snapshots).
- A test whose spec the [step codec](/framework/reference/embedding/#steps) reads has `stepResults`: every step of the test and how it went. See [Steps of a test](#steps-of-a-test).
- A test with a step whose locator matched nothing, so that one of its fallbacks (`withFallbacks`) found the element, has `fallbacks: [{ "step", "from", "to", "single" }]`: the step's number, the locator that is out of date, the fallback that worked, and whether it matched exactly one element. The test itself passes.
- A test with steps limited to other browsers (`if (browserName === "chrome") { … }`, written by the [step codec](/framework/reference/embedding/#steps)) has `skippedSteps: [{ "step", "browsers" }]`: each step's number and the browsers it runs in. They did not run in the result's `browser`. A test without such steps has no `skippedSteps` field.
- A test that called `page.screenshot({ name })` has `screenshots: [{ "name": "after-sign-in", "path": "screenshots/firefox/login/Login-signs-in/after-sign-in.png" }]`. `path` is relative to the `result/` folder and uses `/`. See [Screenshots](#screenshots).
- A test that ran [`test.step`](/framework/write-tests/organise/#steps-expected-failures-and-timeouts) has `steps: [{ "title", "status", "duration", "error", "steps" }]`: `status` is `"passed"`, `"failed"` or `"skipped"`, `error` is present on a failed step and `steps` holds the nested ones. A test with no steps has no `steps` field. A test marked `test.fail()` or `test.slow()` has the matching entry in `annotations`.
- Everything in the report is passed through [secret masking](/framework/write-tests/environments/#masking).

### Page logs

The page's console output and uncaught exceptions are kept while a test runs (the newest 1000 entries). Config `logs.capture` decides which tests get them in the report:

- `"failures"` (default): only failed tests
- `"all"`: every test
- `"off"`: none

Each entry has `level` (`debug`, `info`, `warn`, `error`), `type` (`console`, `javascript` for an uncaught exception, or another type the browser reports), `method` for console calls, `text` and `timestamp`. When the buffer overflowed, `logsDropped` says how many entries were lost.

### Failing on page errors and route errors

- With `logs.failOnPageError: true`, a test that passed fails when the page threw an uncaught exception. `logs.ignoreErrors` skips known noise; `page.allowPageErrors()` opts one test out.
- If the browser goes away during a test (a person closes the window, or it crashes), the test fails at once with `The browser was closed while the test was running`, and the next test starts with a browser of its own.
- An error thrown inside a `page.route` handler fails a test that otherwise passed (the mock didn't do what the test meant).

### Skipped tests

A test marked `test.skip` or `test.fixme` (or inside a `describe.skip` / `describe.fixme`), and a test that skipped itself with `test.skip(condition, reason)`, is reported with the status `"skipped"`:

```json
{
  "name": "Checkout > coupon on staging",
  "file": "/work/src/tests/checkout.spec.ts",
  "browser": "firefox",
  "startTime": 130.2,
  "duration": 0,
  "status": "skipped",
  "annotation": "fixme",
  "reason": "broken on staging"
}
```

- `annotation` is `"skip"` or `"fixme"`. `reason` is there only when a reason was given: `{ reason }` on `test.skip`, `test.fixme`, `describe.skip` or `describe.fixme`, or `test.skip(condition, reason)` inside a test, and is [masked](/framework/write-tests/environments/#masking) like the rest of the report.
- `duration` is 0. A test that is marked skipped never launches a browser; one that skips itself from the inside has launched it, and closes it again.
- It emits `test-start` and then `test-end` with the skipped result, and counts in `run-start.total`.
- The run `status` stays `"success"` when nothing failed, and the command exits with 0. Count from `tests`: `success`, `failed` and `skipped` are the three outcomes of a finished test.
- The console prints a dim dash line and counts them: `- coupon on staging (fixme: broken on staging)`, `- old checkout (skipped)`, and `3 passed, 2 skipped` at the end.
- In a [flow](/framework/run-tests/flows/#nodes), a Test or Group node whose tests are skipped counts as passed.

### Tests that were run again

With `retries` above 0 ([Retries](/framework/run-tests/parallel/#retries)), a failing test is run again with a fresh browser. It is still one result, the last attempt's, with three more fields that are there only when the test was run again:

- `retry`: the attempt this result is from, counting from 1 (`retry: 1` is the first run again).
- `flaky`: `true` when the test passed after at least one failed attempt.
- `previousAttempts`: the errors of the attempts before this one, in order, with the same fields as a failed result's error (`message`, `type`, `stack`, `expected`, `actual`). They are [masked](/framework/write-tests/environments/#masking) like the rest of the report.

A flaky pass (the status is `"success"`):

```json
{
  "name": "Checkout > pays",
  "file": "/work/src/tests/checkout.spec.ts",
  "browser": "chrome",
  "startTime": 4210.7,
  "duration": 2110.3,
  "status": "success",
  "retry": 1,
  "flaky": true,
  "previousAttempts": [
    { "message": "Timed out 1000ms waiting for ...", "type": "assertion" }
  ]
}
```

A test that failed every attempt (`retries: 2`) is `failed`, with the last attempt's own error fields, and the two before it:

```json
{
  "name": "Checkout > pays",
  "file": "/work/src/tests/checkout.spec.ts",
  "browser": "chrome",
  "startTime": 9120.4,
  "duration": 1500.8,
  "status": "failed",
  "message": "Timed out 1000ms waiting for ...",
  "type": "assertion",
  "retry": 2,
  "previousAttempts": [
    { "message": "Timed out 1000ms waiting for ...", "type": "assertion" },
    { "message": "Timed out 1000ms waiting for ...", "type": "assertion" }
  ]
}
```

- `startTime` and `duration` are the last attempt's.
- The run `status` stays `"success"` when every failed test passed on a retry. Count flaky tests from `tests` (`flaky: true`).
- A test that was not run again has none of the three fields. An aborted run is never retried, and neither is a test that skips itself.
- Screenshots of the first attempt are in the test's folder; those of attempt n are in a `retry-<n>` folder inside it (see [Screenshots](#screenshots)). The result lists the last attempt's.
- The console marks a retried test: `✔ pays (2.1s, passed on retry 2)`, `✖ pays (1.5s, failed after 2 retries)`, and the summary counts flaky tests inside the passed: `5 passed (1 flaky)`.

### Quarantined tests

A failed result of a test in the project's quarantine ([Quarantine](/framework/run-tests/parallel/#quarantine)) has `"quarantined": true` next to its error fields. The run `status` stays `"success"` when every failed test is quarantined. A quarantined test that passes has no `quarantined` field.

## Events

A run reports what happens as events (`--json` prints them, `onEvent` receives them, see [Command line](/framework/reference/cli/#--json) and [Embedding in your own app](/framework/reference/embedding/)). With more than one browser the numbers and the labels change:

- `run-start` has `total`, which counts every test in every browser (3 tests in 2 browsers: 6), and `browsers`. It has `workers` when the run uses more than one, and `shard` when the run is a [shard](/framework/run-tests/parallel/#sharding).
- `test-start` and `test-end` have `browser`, and `test-end`'s `result` has it too. A skipped test emits both, one after the other.
- A test that is run again emits `test-start` **once per attempt**, with `retry: n` (from 1) on the attempts after the first, and `test-end` **once**, with the final result. A test with `retries: 2` that passes on its third run emits `test-start`, `test-start` (`retry: 1`), `test-start` (`retry: 2`) and then one `test-end`. Do not match starts to ends one for one: a row is a test, keyed by `file`, `name` and `browser`.
- The console output ends each test line with its browser (`[chrome]`) when a run has more than one browser, and names the browsers in its header. A run with one browser prints no label.

## Screenshots

`page.screenshot({ name })` in a test saves the image under `result/screenshots/<browser>/<spec file under srcDir, without extension>/<test name>/<name>.png` (`<name>.jpg` with `type: "jpeg"`). A spec outside `srcDir` uses its path relative to `srcDir` without the leading `../`, so its screenshots stay in `result/screenshots/`. The test name and the screenshot name keep letters, digits, `-` and `_` (the rest becomes `-`), and a repeated name in one test gets `-2`, `-3`, …. Outside a run (a script that launches a browser itself) the file is `result/screenshots/<name>.png` (or `.jpg`) in the project folder. The paths are listed in the report, see above.

The screenshots of a test that is run again: the first attempt's are in the folder above, those of attempt n (`retry: n`) in `.../<test name>/retry-<n>/`, so no attempt overwrites another. The result lists the last attempt's.

## Steps of a test

`stepResults` lists every step of the test in the order of its spec: each statement of the test body is a step, as the step editor shows them, and inside a [`test.step`](/framework/write-tests/organise/#steps-expected-failures-and-timeouts) group each statement of the group is a step of its own. Steps are numbered from 1, and the numbers run on through groups.

```json
"stepResults": [
  { "step": 1, "action": { "kind": "goto", "url": "/checkout" }, "status": "passed", "duration": 912 },
  {
    "group": "Pay",
    "status": "failed",
    "duration": 5210,
    "steps": [
      { "step": 2, "action": { "kind": "fill", "…": "…" }, "status": "passed", "duration": 180 },
      { "step": 3, "action": { "kind": "click", "…": "…" }, "status": "failed", "duration": 5030 }
    ]
  },
  { "step": 4, "action": { "kind": "custom" }, "status": "not-run" }
]
```

- `action` is the step as the step codec reads it (the same shape the step editor uses); a statement it does not read is `{ "kind": "custom" }`, without its code.
- `status` is `"passed"`, `"failed"` (the step the test failed at), `"skipped"` (the spec limits it to other browsers; `browsers` names them), `"healed"` (it passed, and its locator found the element with a fallback; `healed` has `from` and `to`, as in `fallbacks`) or `"not-run"` (the test failed before it).
- `duration` is in milliseconds, from the step's first use of the page to the next step's, and `startedAt` is when it started (milliseconds since 1970, as a log entry's `timestamp`). A step that never uses the page (a calculation, a log line) has neither.
- A group has its title in `group`, its own `status` and `duration`, and its steps in `steps`.
- The failing step is the one the failure's stack points at, else the last step the test got to. A test that failed after its body (in a hook, or because of its page's logs) has no failed step.
- A test the step codec cannot find in its file (made in a loop, for example) has no `stepResults`.

While a test runs, each step it gets to is an event, `{ "type": "test-step", "name", "file", "browser", "step", "total" }`, with `total` the number of steps.

## DOM snapshots

When a test fails, the run keeps its page as a DOM snapshot: one HTML file that shows what the page looked like, without running or loading anything. It is saved as `result/failures/<browser>/<spec file>/<test name>/page.html.gz` (gzip) and listed in the test's result:

```json
"domSnapshots": [
  {
    "when": "failure",
    "path": "failures/firefox/checkout.spec/Pays-by-card/page.html.gz",
    "viewport": { "width": 1280, "height": 720 },
    "scroll": { "x": 0, "y": 480 }
  }
]
```

What is in the file:

- The elements as they were, open shadow roots included, with form fields in the state they had (typed text, ticked boxes, the chosen option).
- The styles, written out as `<style>`: the page's stylesheets, rules added by script and adopted stylesheets. A stylesheet on another origin is fetched once by the run; when that fails the page is shown without it.
- Small images and canvases as data. An image that could not be kept is an empty box of the same size.
- Where the page was scrolled to: open the file at `#samurai-scroll` to start there.
- The document of an iframe on the page's own origin, written the same way, in the frame's `srcdoc` (up to three frames deep). A stylesheet of another origin inside a frame is left out.
- The element the failing step acted on or waited for, when the step codec reads the step (a click, a fill, a check of an element, …) and its locator matches exactly one element: it carries `data-samurai-target`, and the entry has `target`, with the element's `box` in CSS pixels from the top left of the page (frames included) and the `attribute` that names it best (`data-testid`, `id`, `name` or `aria-label`, in that order):

```json
"target": {
  "box": { "x": 412, "y": 588, "width": 120, "height": 32 },
  "attribute": { "name": "data-testid", "value": "pay-now-button" }
}
```

What is never in it:

- Scripts, event handlers and `javascript:` addresses, so the file cannot run anything.
- The value of a password field, of a one-time code or card field (`autocomplete`) and of a hidden input.
- The values of your secrets: they are masked as everywhere in the report.
- Cookies and storage.
- The content of an iframe of another origin, or of one still loading: it is an empty box.

To leave more out, name the elements in the config; their text, values and images are replaced:

```typescript
export default defineConfig({
  domSnapshot: { mask: [".iban", "[data-private]"] },
});
```

The default keeps the page only as the test failed: the page as the failing step found it (`"when": "before"`) needs a snapshot of every step, so only `retain-on-failure` and `each-step` have it (see [A snapshot after every step](#a-snapshot-after-every-step)). `domSnapshot: "off"` (or `SAMURAI_DOM_SNAPSHOT=off` for one run) keeps none. A page larger than 5 MB is not kept: its entry has `"tooLarge": true` and no `path`. Taking the snapshot takes at most 3 seconds and never changes the test's result. The entry of a test that failed at a step has that step's number in `step` (see [Steps of a test](#steps-of-a-test)).

### A snapshot after every step

Two modes also take a snapshot after each step: when a use of the page (an action, a check, a navigation) has finished, before the test goes on. A step that uses the page more than once keeps the last one.

- `domSnapshot: "retain-on-failure"` holds them while the test runs and keeps them only when it fails. A test that passes leaves nothing.
- `domSnapshot: "each-step"` keeps them for every test.

```json
"domSnapshots": [
  { "when": "after", "step": 1, "path": "dom/firefox/checkout.spec/Pays-by-card/step-001.html.gz", "viewport": { "…": "…" }, "scroll": { "…": "…" } },
  { "when": "after", "step": 2, "path": "dom/firefox/checkout.spec/Pays-by-card/step-002.html.gz", "viewport": { "…": "…" }, "scroll": { "…": "…" } },
  { "when": "failure", "step": 3, "path": "failures/firefox/checkout.spec/Pays-by-card/page.html.gz", "viewport": { "…": "…" }, "scroll": { "…": "…" } }
]
```

The snapshots are saved as `result/dom/<browser>/<spec file>/<test name>/step-<nnn>.html.gz`, masked like the failure's. A step that never uses the page has none. The step a test failed at has no snapshot of its own: its page is the failure's snapshot, and an entry with `"when": "before"` names the page as that step found it (the same file as the last snapshot before it), so the two can be compared. A stylesheet of 1 KB or more is stored once for the run in `result/dom/resources/<sha256>.css` and linked from the snapshot as `samurai-resource:<sha256>.css`, so a step snapshot opened on its own shows the page without those styles; the SAMURAI app puts them back. The failure's snapshot keeps every style in itself.

Each snapshot adds time to its step, more on a large page and in a loop that uses the page many times: measure it on your own application before you turn `each-step` on for a whole suite. The time a snapshot takes is not counted in the step's `duration`.

The file holds what the page showed, so treat it like a screenshot: it can contain personal data that was on the page.

## Logs and artefacts

| Path                            | Content                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `result/report.json`            | The report above                                                                                                          |
| `result/downloads/`             | Files downloaded during tests (`downloadsDir`)                                                                            |
| `result/screenshots/<browser>/` | Screenshots taken with `page.screenshot({ name })`, in a folder per browser                                               |
| `result/failures/<browser>/`    | The DOM snapshot of each failed test (`page.html.gz`), in a folder per test                                               |
| `result/dom/`                   | The DOM snapshots after each step, and the stylesheets they share (`resources/`), with `retain-on-failure` or `each-step` |
| `logs/combined.log`             | Framework log, all levels                                                                                                 |
| `logs/error.log`                | Framework errors                                                                                                          |

With `outputDir` (`runTests` and `runFlowInProject`, from 0.17.0), the report and the screenshots go to that folder instead of `result/`, so each run keeps its own; see [Embedding in your own app](/framework/reference/embedding/#running-tests-from-code).

`logs/` is in the project folder and exists once a run has started; nothing is written to it by commands that have no project, such as `samurai --version`. `logs/` and `result/` are git-ignored.
