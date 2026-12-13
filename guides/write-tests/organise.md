---
title: "Organise tests"
description: "Test files, describe groups, serial mode, steps, inputs and outputs, and skip or only"
---

A test is a function in a file that ends in `.spec.ts`. This page covers how to group tests, skip some and pass values between them.

## Test files

A test file ends in `.spec.ts` and lives under `srcDir` (see [Configuration](/framework/reference/configuration/)). Importing `test`, `describe` and `expect` from `@revektory/samurai-framework` registers tests when the file is loaded:

```ts
import { describe, expect, test } from "@revektory/samurai-framework";

describe("Checkout", () => {
  describe("as a guest", () => {
    test("applies a coupon", async ({ page }) => {
      await page.goto("/cart");
      await page.getByLabel("Coupon").fill("SPRING");
      await page.getByRole("button", { name: "Apply" }).click();
      await expect(page.getByTestId("discount")).toHaveText("-10%");
    });
  });
});
```

- `test(title, fn)` registers a test. `fn` is an async function that receives the [fixtures](/framework/write-tests/fixtures/#fixtures).
- `describe(title, fn)` groups tests. The callback runs immediately, must be synchronous and only registers tests; it nests.
- The test's full name is the titles joined with `>`: `Checkout > as a guest > applies a coupon`. Results are keyed by file and full name, so equal titles in different files stay apart.
- Each test gets its own browser, started fresh and closed afterwards, so no cookies or storage carry over. Tests that depend on each other can be put in a [serial block](#serial-mode).

## Serial mode

Tests that build on each other (create, edit, delete) belong in a serial block. Its tests run in order on the same worker, and when one fails the rest of the block is not run:

```ts
test.describe.serial("order", () => {
  test.beforeAll(() => {
    /* once for the block */
  });

  test("creates", async ({ page }) => {
    /* ... */
  });
  test("pays", async ({ page }) => {
    /* ... */
  });
  test("ships", async ({ page }) => {
    /* ... */
  });
});
```

- **Ways to write it.** `test.describe.serial(title, fn)`, or `test.describe.configure({ mode: "serial" })` as the first line of a `describe` block. At the top of a file the same call makes the whole file one block. `test.describe.parallel(title, fn)` and `mode: "parallel"` are the other way round (see [Parallel runs](/framework/run-tests/parallel/#parallel-runs)); `mode: "default"` takes a block back to what the config says. `describe.configure` accepts only `mode`; anything else is an error (`describe.configure(): unknown option "retries"`).
- **A failure skips the rest.** The tests after the failed one are reported as `skipped` (`annotation: "skip"`) with the reason `serial: an earlier test failed`, and they never start a browser. The run fails because of the test that failed. A test that skips itself (`test.skip(condition)`) or is marked `skip` does not stop the block.
- **Retries run the whole block again.** With `retries` ([Retries](/framework/run-tests/parallel/#retries)), a failing test in a serial block does not run alone again: the block starts over from its first test, with a new worker (the old one leaves and runs its `afterAll` hooks), so state left by the first attempt is gone. Each test is still one result, from the last attempt, with `retry` saying which attempt that was, and `previousAttempts` holding the errors of the test that failed before. A test in the block that passed before the failure and again after it is marked `retry` but not `flaky`. The console and the report show a test of a block once the block's last attempt is known; without retries each test is shown as it ends.
- **Hooks.** `beforeAll` and `afterAll` of the block run once per attempt at the block, on the worker that runs it. `beforeEach` and `afterEach` run for every test as usual.
- **Nesting.** A `describe` inside a serial block is part of the block; the outermost serial block counts. A block is never split over workers or [shards](/framework/run-tests/parallel/#sharding), also not with `fullyParallel`.
- **Groups and filters.** A block is made of the tests that are selected: `--grep`, `--group` and a `test.only` can leave tests out, and the rest still run in order. A group with `workers: 1` and a serial block combine: nothing in the group runs beside the block.

## Skipping, focusing and fixing later

```ts
import { describe, expect, test } from "@revektory/samurai-framework";

test.skip("old checkout", async ({ page }) => {}); // registered, never run
test.fixme("coupon on staging", async ({ page }) => {}); // like skip: known to be broken, fix later
test.only("focus on this one", async ({ page }) => {}); // only the focused tests run

describe.skip("legacy", () => {
  /* every test inside is skipped */
});
describe.fixme("flaky area", () => {
  /* ... */
});
describe.only("new area", () => {
  /* every test inside is focused */
});

// Say why, with an optional { reason } before the body
test.skip(
  "checkout v2",
  { reason: "waits for the new payments API" },
  async ({ page }) => {},
);
describe.fixme("search", { reason: "flaky on staging" }, () => {
  /* every test inside gets the reason */
});

test("needs Chrome", async ({ page, browserName }) => {
  test.skip(browserName !== "chrome", "needs Chrome"); // skips this test from the inside
  // ...
});
```

- **`skip` and `fixme`** register the test but do not run it. It never launches a browser and is reported as `skipped` with `annotation: "skip"` or `"fixme"`. A modifier on a `describe` applies to every test inside it, also in nested blocks.
- **`{ reason }`** between the title and the body of `test.skip`, `test.fixme`, `describe.skip` and `describe.fixme` says why the tests are not run. It is optional. The reason shows in the console, the report and `samurai list`. A test gets the reason of the skip or fixme that applies to it: its own, else the closest `describe` around it.
- **`only`** narrows the run: when any selected test is focused, only the focused ones run, and the others are not run and not reported. It applies after `--group` and `--grep` have chosen the tests, so a focused test they leave out narrows nothing. A skip wins over a focus: a `test.skip` inside a `describe.only` stays skipped.
- **`test.skip(condition, reason)`** inside a test (or a `beforeEach` hook) ends it as skipped when the condition is true (the reason goes into the report); when it is false nothing happens. The browser has launched by then, and the rest of the test does not run. `test.fixme(condition, reason)` is the same with the `fixme` annotation. The condition may be a synchronous function of the fixtures: `test.skip(({ browserName }) => browserName === "firefox", "needs Chrome")`. A condition function outside a running test throws.
- **`forbidOnly`** refuses a run that contains a `.only`, so a forgotten focus cannot shrink a suite unseen. It is on by default when `CI` is set, see [Configuration](/framework/run-tests/ci/#forbidonly).

Skipped tests count in the run (`run-start.total`) and in the report, never as failures: a run whose tests passed or were skipped succeeds. See [Reports](/framework/run-tests/reports/#skipped-tests).

## Steps, expected failures and timeouts

**`test.step(title, body, { timeout? })`** runs `body` as a named step of the running test and returns its value. Steps nest. A step that throws is marked failed and rethrows, so the test fails as it would without the step. With `timeout` (milliseconds), a step that takes longer fails with `step "title" timed out after N ms`; its body keeps running, as nothing can stop it. `test.step` works on a `test` made by `test.extend` too, and throws `step(): no test is running` outside a test or hook.

```ts
const total = await test.step("add to the cart", async () => {
  await test.step("open the shop", () => page.navigateTo("/shop"));
  await page.getByRole("button", { name: "Add" }).click();
  return page.locator("#total").textContent();
});
```

The report entry of a test that ran steps has `steps: [{ title, status, duration, error?, steps? }]` (`status` is `"passed"`, `"failed"` or `"skipped"`; `error` is the message of what the step threw; `steps` holds the nested ones). A step still running when the test ended is listed as failed with the error `the test ended before the step finished`. The field is absent when a test ran no steps.

**`test.fail()`** says the test is expected to fail. A test that fails is then reported as passed, and one that passes is reported as failed with `expected to fail, but passed`. A timeout is not the failure it was waiting for and is reported as usual. Forms:

- `test.fail("title", fn)` or `test.fail("title", { reason }, fn)` registers a test expected to fail.
- `test.fail()` inside a test or a `beforeEach` hook marks the running test; `test.fail(condition, reason)` does it when the condition is true. The condition is a boolean or a synchronous function of the fixtures, as with `test.skip`.
- `test.fail(true, reason)` in a `describe` block (or at the top of a file) marks every test in it. There the condition must be a boolean.

A marked test has the annotation `{ type: "fail" }` (with the reason as `description`) in its report entry, and `testInfo.expectedStatus` is `"failed"`.

**`test.slow()`** triples the timeout of the test, once, and adds the annotation `slow`. It takes the same arguments as `test.fail()` without a title: `test.slow()`, `test.slow(condition, reason)`, and `test.slow(true)` in a `describe` block for every test in it.

**`test.setTimeout(ms)`** (or `testInfo.setTimeout(ms)`) sets the timeout of the running test, in a test body or a hook; `0` removes it. The new limit counts from the start of the test, so the time already spent counts against it: lowering it below the time spent ends the test at once. `testInfo.timeout` is the limit in force. Errors read `setTimeout(): ...`, `fail(): ...`, `slow(): ...` and `step(): ...`.

## Test info

`testInfo` (a fixture) and `test.info()` (callable in the test body and in `beforeEach` / `afterEach` hooks, and the same object) tell a test about itself. `test.info()` throws `info(): no test is running` anywhere else, such as in `beforeAll`.

| Field                                       | What it is                                                                                                                                                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`, `titlePath`                        | The test's title, and the `describe` titles followed by it                                                                                                                                                                       |
| `file`, `line`, `column`                    | Absolute path of the spec and where `test(...)` is written (`line` and `column` are left out when unknown)                                                                                                                       |
| `retry`                                     | The attempt, from 0: 1 is the first run again (see [Retries](/framework/run-tests/parallel/#retries))                                                                                                                            |
| `workerIndex`                               | Same as the fixture                                                                                                                                                                                                              |
| `project.name`                              | The name of the [group](/framework/reference/configuration/#groups) being run (a Playwright "project" is a group here), else the browser name                                                                                    |
| `config`                                    | `{ baseURL, timeout }` of the run                                                                                                                                                                                                |
| `annotations`                               | An array you can push `{ type, description? }` to; the notes are listed in the report entry                                                                                                                                      |
| `status`, `expectedStatus`                  | `status` is `undefined` while the body runs, then `"passed"`, `"failed"` or `"skipped"` before the `afterEach` hooks; `expectedStatus` is `"passed"`, or `"failed"` after [`test.fail()`](#steps-expected-failures-and-timeouts) |
| `errors`                                    | The errors of the body or of a `beforeEach` hook, filled before the `afterEach` hooks (same shape as an error in the report)                                                                                                     |
| `timeout`, `setTimeout(ms)`                 | The time limit in milliseconds (0: none), and a way to change it; see [timeouts](#steps-expected-failures-and-timeouts)                                                                                                          |
| `slow()`, `fail()`, `skip()`, `fixme()`     | The same as `test.slow()`, `test.fail()`, `test.skip()` and `test.fixme()`, each taking an optional `condition` boolean (default `true`) and a `description`                                                                     |
| `duration`                                  | Milliseconds since the attempt started; fixed once the body is done                                                                                                                                                              |
| `outputDir`                                 | The folder for this attempt's attachments, `attachments/<browser>/<spec>/<test>[/retry-n]` in the result folder                                                                                                                  |
| `attach(name, { body, path, contentType })` | Saves a string or `Buffer` `body`, or copies the file at `path`, into `outputDir` and lists it in the report entry. Give one of `body` and `path`. String bodies are masked like the rest of a report                            |

```ts
test.afterEach(async ({ page, testInfo }) => {
  if (testInfo.status === "failed")
    await testInfo.attach("page-html", {
      body: await page.content(),
      contentType: "text/html",
    });
});
```

A test that attached files has `attachments: [{ name, contentType, path }]` in its report entry (`path` is relative to the result folder), and one that pushed annotations has `annotations`. Both fields are absent otherwise, so existing reports read the same.

A test can also declare annotations up front, in its options: `test("pays", { annotations: [{ type: "plan", description: "plans/pay.plan.md" }] }, async ({ page }) => { ... })`. Each entry is `{ type, description? }` (`type` is a non-empty string; anything else is a `test(): ...` error). Every run of the test starts with them, so the report lists them first, before notes the test pushes itself or `test.fail()` / `test.slow()` add. The recorder and the agent read, keep and write this option (a spec edited by them keeps it as written); `generate --plan` uses it to record which plan made a test.

A test's options can also hold `use`: [use options](/framework/write-tests/fixtures/#a-tests-own-use-options) for that test only, such as `test("finds a shop", { use: { permissions: ["geolocation"], geolocation: { latitude: 52.37, longitude: 4.9 } } }, async ({ page }) => { ... })`. They win over the `test.use()` calls around the test and are checked the same way. The editor and the agent read and write its `permissions` and `geolocation`; its other options stay as written.

## Inputs and outputs

A test can declare named text **inputs**, each with a default, and **outputs**, text it reads from the page. In a [flow](/framework/run-tests/flows/#inputs-and-outputs) a later test's input gets the output of the same name that an earlier test saved: an order number made by one test is searched for by the next.

```ts
test(
  "places an order",
  { inputs: { email: "guest@example.com" }, outputs: ["orderId", "total"] },
  async ({ page, inputs, outputs }) => {
    await page.goto("/checkout");
    await page.getByLabel("Email").fill(inputs.email);
    await page.getByRole("button", { name: "Place order" }).click();
    await outputs.save(
      "orderId",
      page.getByTestId("confirmation"),
      /Order #(\d+)/,
    );
    await expect(page.getByTestId("total")).toHaveText(/€[\d.]+/, {
      output: "total",
    });
  },
);
```

- **Declaring.** `test`, `test.only`, `test.skip` and `test.fixme` take an options object before the body: `{ reason?, inputs?, outputs? }`. `inputs` maps each name to its default (a string); `outputs` lists names. `reason` only applies to `skip` and `fixme`: on `test` and `test.only` it throws.
- **Names** are identifiers (letters, digits and `_`, not starting with a digit). `status`, `durationMs` and `error` (a flow node's own result fields) and `__proto__`, `constructor` and `prototype` are not allowed, and an output can't be listed twice. A bad name throws when the test is registered, for example `test(): output "order-id" is not a valid name`.
- **`inputs`** gives each declared input the value the run supplies, else its default. A test run on its own (`samurai run`) uses the defaults. Reading an undeclared name throws `inputs.x: not declared, add it to the test's inputs`.
- **`outputs.save(name, locator, pattern?)`** waits, up to the [expect timeout](/framework/write-tests/check/), for the element to have text and saves its trimmed text. Without a pattern it waits for non-empty text; with one it waits until the text matches and saves the pattern's first capture group, else the whole match. It fails like a `toHaveText` that timed out, and must be awaited.
- **`{ output }`** saves a value on the way: `fill(value, { output })` saves the typed value, and `toHaveText`, `toContainText`, `toHaveValue` and `toHaveAttribute` save the value that passed (a `RegExp`'s first group, else its match; with a string, the whole value read). Not with `.not`, and only inside a test. See [Check results](/framework/write-tests/check/#saving-what-passed-as-an-output).
- **Every declared output must be saved.** A test that passes without saving one fails with `output "total" was never saved`, so a flow never goes on with an empty value. Saving a name the test did not declare throws.
- **Results** carry them: a test's result has `inputs` (the values it read) and `outputs` (what it saved), each absent when the test declares none. `listTests` gives each test's declared `inputs` (with defaults) and `outputs`; `runTests({ inputs })` supplies values (see [Embedding in your own app](/framework/reference/embedding/#running-tests-from-code)).

Inputs and outputs are plain text, never secrets: keep passwords in `secrets`.

## How a test ends

- **Passes** when the function resolves and nothing below applies.
- **Fails** when the function throws. The error, its type (`error`, `assertion` or `timeout`) and a stack go into the [report](/framework/run-tests/reports/).
- **Times out** after the environment's/project's `timeout` (default 30 s), unless the test changes it with [`test.slow()` or `test.setTimeout()`](#steps-expected-failures-and-timeouts). The test is reported as timed out and its browser is closed.
- **Fails when a declared output was never saved.** See [Inputs and outputs](#inputs-and-outputs).
- **Fails on a forgotten `await`.** `expect(locator).toBeVisible()` returns a promise. A matcher that was never awaited is reported as `expect(locator).toBeVisible() was not awaited`.
- **Can be run again.** With `retries` set, a failing test is run again with a fresh browser; see [Retries](/framework/run-tests/parallel/#retries).
- **Can fail on page errors.** With `logs.failOnPageError: true`, a test that passed fails when the page threw an uncaught exception. Opt out inside a test with `page.allowPageErrors()`.

## Tips

- Prefer role, label and test-id [locators](/framework/write-tests/find/); they survive layout changes better than CSS or XPath.
- Don't sleep. Actions and assertions wait for you; for anything else use [`waitFor`](/framework/write-tests/act/#waiting-for-state), [`waitForLoadState`](/framework/write-tests/pages/#waiting), `waitForNetworkIdle` or `waitForResponse`.
- Keep passwords and tokens in `secrets`, never in `variables` or in the spec.
