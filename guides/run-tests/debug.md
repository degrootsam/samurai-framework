---
title: "Debug a failing test"
description: "Find out why a test fails: its message, a screenshot, the page log and the timeouts"
---

Start with the message of the failing test. It says what was expected and what the page showed.

## Run only that test, and watch it

```sh
npx samurai run checkout -g "applies a coupon" --no-headless
```

`--grep` takes a part of the test's name.

## Read the message

- **A check that failed** names the locator, what was expected and what was received.
- **An `ActionTimeoutError`** names what kept the action waiting (`visible`, `enabled`, `hit target`, …) and what covers the element.
- **The report** in `result/report.json` has the rest: the steps, the page's console and the errors it threw. See [Reports](/framework/run-tests/reports/).

## Look at the page

Take a screenshot just before the step that fails:

```ts
await page.screenshot({ path: "out/debug.png" });
```

To keep the page's console for tests that pass too, set `logs: { capture: "all" }` in `samurai.config.ts`.

## Timeouts at a glance

| What                              | Default      | Set with                                                     |
| --------------------------------- | ------------ | ------------------------------------------------------------ |
| One whole test                    | 30 s         | `timeout`, `--timeout`                                       |
| Actions, assertions, `waitFor`    | 5 s          | `expect.timeout`, `--expect-timeout`, per call `{ timeout }` |
| Navigation and `waitForLoadState` | 30 s         | `navigation.timeout`, per call `{ timeout }`                 |
| A protocol command                | 30 s         | `bidi.commandTimeout`                                        |
| A `page.route` handler            | 30 s         | `network.routeTimeout`                                       |
| Network idle                      | 500 ms quiet | `network.idleTime`, per call `{ idleTime }`                  |
