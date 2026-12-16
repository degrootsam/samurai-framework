---
title: "Organise tests"
description: "Test files, describe groups, serial mode, steps, inputs and outputs, and skip or only"
---

A test is a function in a file that ends in `.spec.ts`. This page covers how to group tests, skip some and pass values between them.

## Test files

Spec files live under `srcDir` (see [Configuration](/framework/reference/configuration/)):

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

- `test(title, fn)` adds a test. `fn` gets the [fixtures](/framework/write-tests/fixtures/#fixtures).
- `describe(title, fn)` groups tests, and can nest.
- The full name joins the titles: `Checkout > as a guest > applies a coupon`.
- Each test gets a fresh browser, so nothing carries over. For tests that build on each other, use [serial mode](#serial-mode).

## Serial mode

Tests that build on each other (create, edit, delete) go in a serial block. They run in order, and when one fails the rest are skipped:

```ts
test.describe.serial("order", () => {
  test("creates", async ({ page }) => {});
  test("pays", async ({ page }) => {});
  test("ships", async ({ page }) => {});
});
```

- Or write `test.describe.configure({ mode: "serial" })` as the first line of a block or file.
- With [retries](/framework/run-tests/parallel/#retries), the whole block runs again from the start.
- A serial block always stays on one worker and one shard.

## Skipping, focusing and fixing later

```ts
test.skip("old checkout", async ({ page }) => {}); // never run
test.fixme("coupon on staging", async ({ page }) => {}); // broken, fix later
test.only("focus on this one", async ({ page }) => {}); // only focused tests run

describe.skip("legacy", () => {});
describe.only("new area", () => {});

// Say why
test.skip(
  "checkout v2",
  { reason: "waits for the new payments API" },
  async ({ page }) => {},
);

// Skip from inside, on a condition
test("needs Chrome", async ({ page, browserName }) => {
  test.skip(browserName !== "chrome", "needs Chrome");
});
```

- `skip` and `fixme` don't run the test. It's reported as skipped, with the reason.
- `only` runs just the focused tests. A skip beats a focus.
- On CI, [`forbidOnly`](/framework/run-tests/ci/#forbidonly) refuses a run with `.only` in it.
- Skipped tests never fail a run. See [Reports](/framework/run-tests/reports/#skipped-tests).

## Steps, expected failures and timeouts

**`test.step`** names a part of the test. Steps nest and show in the report:

```ts
const total = await test.step("add to the cart", async () => {
  await test.step("open the shop", () => page.goto("/shop"));
  await page.getByRole("button", { name: "Add" }).click();
  return page.locator("#total").textContent();
});
```

Give a step `{ timeout }` in ms to limit it.

| Call                  | Does                                                           |
| --------------------- | -------------------------------------------------------------- |
| `test.fail()`         | The test is expected to fail. Passing then counts as a failure |
| `test.slow()`         | Triples the test's timeout                                     |
| `test.setTimeout(ms)` | Sets the test's timeout. `0` removes it                        |

`test.fail` and `test.slow` also take `(condition, reason)`, and work for a whole `describe` block.

## Test info

`testInfo` (a fixture) or `test.info()` tells a test about itself:

| Field                                       | What it is                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `title`, `titlePath`                        | The title, and the titles above it                                        |
| `file`, `line`, `column`                    | Where the test is written                                                 |
| `retry`                                     | The attempt, from 0                                                       |
| `workerIndex`                               | The worker                                                                |
| `project.name`                              | The [group](/framework/reference/configuration/#groups), else the browser |
| `config`                                    | `{ baseURL, timeout }`                                                    |
| `annotations`                               | Notes you can add; listed in the report                                   |
| `status`, `expectedStatus`                  | How it went, and how it should go                                         |
| `errors`                                    | The errors so far                                                         |
| `timeout`, `setTimeout(ms)`                 | The time limit                                                            |
| `duration`                                  | Milliseconds so far                                                       |
| `outputDir`                                 | A folder for this attempt's files                                         |
| `attach(name, { body, path, contentType })` | Adds a file to the report                                                 |

```ts
test.afterEach(async ({ page, testInfo }) => {
  if (testInfo.status === "failed")
    await testInfo.attach("page-html", {
      body: await page.content(),
      contentType: "text/html",
    });
});
```

A test's options can also hold:

- `annotations`: notes listed in the report, such as `[{ type: "plan", description: "plans/pay.plan.md" }]`;
- `use`: [use options](/framework/write-tests/fixtures/#a-tests-own-use-options) for that test only.

## Inputs and outputs

A test can take text **inputs**, each with a default, and save text **outputs** from the page. In a [flow](/framework/run-tests/flows/#inputs-and-outputs), a later test's input gets an earlier test's output of the same name.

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

- Names are letters, digits and `_`.
- On its own, a test uses its input defaults.
- `outputs.save(name, locator, pattern?)` waits for the text and saves it, or the pattern's first group.
- Checks and `fill` can save too, with `{ output }`. See [Check results](/framework/write-tests/check/#saving-what-passed-as-an-output).
- Every declared output must be saved, or the test fails.
- Inputs and outputs are plain text. Keep passwords in `secrets`.

## How a test ends

| Ends as   | When                                                                        |
| --------- | --------------------------------------------------------------------------- |
| Passed    | The function finishes                                                       |
| Failed    | It throws, a check fails, an output wasn't saved, or a check wasn't awaited |
| Timed out | It takes longer than `timeout` (30 s by default)                            |

- With `retries`, a failing test runs again. See [Retries](/framework/run-tests/parallel/#retries).
- With `logs.failOnPageError: true`, an uncaught page error fails the test.

## Tips

- Prefer role, label and test-id [locators](/framework/write-tests/find/). They survive layout changes.
- Don't sleep. Actions and checks wait for you. Otherwise use [`waitFor`](/framework/write-tests/act/#waiting-for-state), [`waitForLoadState`](/framework/write-tests/pages/#waiting) or `waitForResponse`.
- Keep passwords and tokens in `secrets`.
