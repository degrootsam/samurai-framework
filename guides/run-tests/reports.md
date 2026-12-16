---
title: "Reports"
description: "The JSON report of a run, its events, screenshots and page logs"
---

Every run prints its results and writes a full report to `result/report.json`.

## What a run does

1. Reads the config, picks the [environment](/framework/write-tests/environments/) and loads its secrets.
2. Starts your [web servers](/framework/reference/configuration/#web-server) and runs [`globalSetup`](/framework/reference/configuration/#global-setup-and-teardown).
3. Runs each test in a fresh browser, in each of the run's [browsers](/framework/run-tests/browsers/#choose-the-browsers).
4. Runs `globalTeardown`, stops the servers and writes the report.

Exit code: 0 all passed, 1 a test failed, 2 usage or configuration error. See [Command line](/framework/reference/cli/) for the console output.

## The report

`result/report.json`:

```json
{
  "duration": 5321.4,
  "status": "failed",
  "environment": "staging",
  "browsers": ["firefox"],
  "tests": [
    {
      "name": "Checkout > applies a coupon",
      "file": "/work/src/tests/checkout.spec.ts",
      "browser": "firefox",
      "duration": 2210.8,
      "status": "success"
    },
    {
      "name": "Checkout > rejects an expired coupon",
      "file": "/work/src/tests/checkout.spec.ts",
      "browser": "firefox",
      "duration": 5004.3,
      "status": "failed",
      "type": "assertion",
      "message": "expect(locator).toHaveText\n  locator: testid=\"coupon-error\"\n  expected: \"Coupon expired\"\n  received: \"\"",
      "expected": "Coupon expired",
      "actual": "",
      "logs": [
        {
          "level": "error",
          "type": "javascript",
          "text": "TypeError: x is undefined"
        }
      ]
    }
  ]
}
```

- `status` is `"success"` when nothing failed. Skipped tests don't count.
- Each test has an entry per browser, and per group with `--group`.
- Times are in milliseconds.
- A failure has `type` (`"error"`, `"assertion"` or `"timeout"`), `message` and `stack`, and for checks `expected` and `actual`.
- Secrets are [masked](/framework/write-tests/environments/#masking) everywhere.

A test entry can also have:

| Field                        | What it holds                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `stepResults`                | Each step and how it went. See [Steps of a test](#steps-of-a-test)                              |
| `steps`                      | The [`test.step`](/framework/write-tests/organise/#steps-expected-failures-and-timeouts) blocks |
| `domSnapshots`               | The page when it failed. See [DOM snapshots](#dom-snapshots)                                    |
| `screenshots`                | Named screenshots. See [Screenshots](#screenshots)                                              |
| `fallbacks`                  | Steps whose main locator found nothing, so a fallback was used                                  |
| `skippedSteps`               | Steps for other browsers                                                                        |
| `fixtures`                   | The [fixtures](/framework/write-tests/fixtures/#fixtures-in-the-report) it used                 |
| `annotations`, `attachments` | Notes and files the test added                                                                  |
| `evidence`                   | With `SAMURAI_FAILURE_EVIDENCE=1`: the failed page as text and a picture                        |

### Page logs

The page's console and errors are kept, per config `logs.capture`:

| Value                  | Kept for     |
| ---------------------- | ------------ |
| `"failures"` (default) | Failed tests |
| `"all"`                | Every test   |
| `"off"`                | None         |

Each entry has `level`, `type`, `text` and `timestamp`.

### Failing on page errors and route errors

- With `logs.failOnPageError: true`, an uncaught page error fails the test. Ignore noise with `logs.ignoreErrors`.
- An error in a `page.route` handler fails the test.
- If the browser closes or crashes mid-test, that test fails and the next one gets a new browser.

### Skipped tests

```json
{
  "name": "Checkout > coupon on staging",
  "browser": "firefox",
  "duration": 0,
  "status": "skipped",
  "annotation": "fixme",
  "reason": "broken on staging"
}
```

- `annotation` is `"skip"` or `"fixme"`, with the `reason` if one was given.
- Skipped tests never fail a run. The console shows them as `- coupon on staging (fixme: broken on staging)`.

### Tests that were run again

With [retries](/framework/run-tests/parallel/#retries), a test is still one result, from its last attempt:

| Field              | Means                                 |
| ------------------ | ------------------------------------- |
| `retry`            | The attempt, from 1                   |
| `flaky`            | `true` when it passed after a failure |
| `previousAttempts` | The errors of the earlier attempts    |

```json
{
  "name": "Checkout > pays",
  "status": "success",
  "retry": 1,
  "flaky": true,
  "previousAttempts": [
    { "message": "Timed out 1000ms waiting for ...", "type": "assertion" }
  ]
}
```

A flaky pass is a pass.

### Quarantined tests

A failure of a [quarantined](/framework/run-tests/parallel/#quarantine) test has `"quarantined": true` and doesn't fail the run.

## Events

`--json` prints events as the run goes (see [Command line](/framework/reference/cli/#--json)):

| Event        | When                                                       |
| ------------ | ---------------------------------------------------------- |
| `run-start`  | The run starts: `total` tests (times browsers), `browsers` |
| `test-start` | An attempt starts. Once per retry                          |
| `test-step`  | A test reaches a step                                      |
| `test-end`   | A test ends, with its result. Once per test                |
| `run-end`    | The run ends, with the summary                             |

## Screenshots

`page.screenshot({ name })` saves to `result/screenshots/<browser>/<spec>/<test>/<name>.png`. Retries go in a `retry-<n>` folder so nothing is overwritten.

## Steps of a test

`stepResults` lists each step of the test, as the step editor shows them:

```json
"stepResults": [
  { "step": 1, "action": { "kind": "goto", "url": "/checkout" }, "status": "passed", "duration": 912 },
  {
    "group": "Pay",
    "status": "failed",
    "steps": [
      { "step": 2, "action": { "kind": "fill", "…": "…" }, "status": "passed", "duration": 180 },
      { "step": 3, "action": { "kind": "click", "…": "…" }, "status": "failed", "duration": 5030 }
    ]
  },
  { "step": 4, "action": { "kind": "custom" }, "status": "not-run" }
]
```

| Status      | Means                             |
| ----------- | --------------------------------- |
| `"passed"`  | It worked                         |
| `"failed"`  | The test failed here              |
| `"healed"`  | It worked with a fallback locator |
| `"skipped"` | It's for another browser          |
| `"not-run"` | The test failed before it         |

## DOM snapshots

When a test fails, its page is kept as one HTML file you can open later. It shows the page as it was, but can't run anything.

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

**In it:** the elements, form values, styles, small images and same-site iframes, and a marker on the element the failing step used.

**Never in it:** scripts, password and card fields, hidden inputs, your secrets, cookies and storage, or other sites' iframes.

Leave out more:

```typescript
export default defineConfig({
  domSnapshot: { mask: [".iban", "[data-private]"] },
});
```

- `domSnapshot: "off"` (or `SAMURAI_DOM_SNAPSHOT=off`) keeps none.
- Pages over 5 MB aren't kept.
- A snapshot never changes the test's result.
- It holds what the page showed, so treat it like a screenshot: it may contain personal data.

### A snapshot after every step

| `domSnapshot`         | Keeps a snapshot after each step |
| --------------------- | -------------------------------- |
| `"retain-on-failure"` | Only for tests that fail         |
| `"each-step"`         | For every test                   |

With these you also see the page as the failing step found it. Each snapshot takes time, so measure on your app before turning on `each-step` for a whole suite.

## Logs and artefacts

| Path                            | Content                   |
| ------------------------------- | ------------------------- |
| `result/report.json`            | The report                |
| `result/downloads/`             | Downloaded files          |
| `result/screenshots/<browser>/` | Named screenshots         |
| `result/failures/<browser>/`    | Snapshots of failed tests |
| `result/dom/`                   | Snapshots after each step |
| `logs/combined.log`             | The framework log         |
| `logs/error.log`                | Framework errors          |

`logs/` and `result/` are git-ignored.
