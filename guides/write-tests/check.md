---
title: "Check results"
description: "Assertions on visibility, text, values, counts, URLs and titles, which retry until they pass"
---

`expect(...)` checks an element, the page or a plain value.

## Elements: `expect(locator)`

These retry until they pass or time out (5 s by default). Always `await` them.

```ts
await expect(page.getByTestId("status")).toHaveText("Saved");
await expect(page.getByRole("alert")).toContainText(/error/i);
await expect(page.getByLabel("Name")).toHaveValue("Sam");
await expect(page.getByRole("link", { name: "Docs" })).toHaveAttribute(
  "href",
  "/docs",
);
await expect(page.getByCss("li.item")).toHaveCount(3);
await expect(page.getByText("Loading")).not.toBeVisible();
await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
await expect(page.getByLabel("Remember me")).toBeChecked();
```

| Matcher                                 | Passes when                                                  |
| --------------------------------------- | ------------------------------------------------------------ |
| `toBeVisible()`                         | It's visible                                                 |
| `toBeHidden()`                          | It's hidden or missing                                       |
| `toBeAttached()`                        | It's in the page                                             |
| `toHaveText(expected)`                  | Its text equals a string, or matches a `RegExp`              |
| `toContainText(expected)`               | Its text contains a string, or matches a `RegExp`            |
| `toHaveValue(expected)`                 | A field's value equals or matches                            |
| `toHaveAttribute(name, expected?)`      | The attribute equals or matches; without a value, it exists  |
| `toHaveCount(n)`                        | Exactly `n` elements match                                   |
| `toBeEnabled()`, `toBeDisabled()`       | It's enabled, or disabled                                    |
| `toBeChecked()`                         | It's checked. `{ checked: false }` for unchecked             |
| `toBeEditable()`                        | It accepts typing                                            |
| `toBeFocused()`                         | It has focus                                                 |
| `toBeInViewport({ ratio })`             | It's (partly) on screen                                      |
| `toBeEmpty()`                           | An empty field, or an element with no text                   |
| `toHaveClass(expected)`                 | Its `class` equals or matches                                |
| `toHaveId(expected)`                    | Its `id` equals or matches                                   |
| `toHaveCSS(name, expected)`             | A computed style equals or matches, such as `rgb(255, 0, 0)` |
| `toHaveJSProperty(name, value)`         | A JavaScript property equals the value                       |
| `toHaveAccessibleName(expected)`        | Its accessible name equals or matches                        |
| `toHaveAccessibleDescription(expected)` | Its accessible description equals or matches                 |

- Each takes `{ timeout }` last: `toBeVisible({ timeout: 15_000 })`.
- `.not` waits for the opposite.
- Text comparisons ignore extra whitespace.
- With an array, `toHaveText` checks each matched element in order.
- A missing element fails every check except `toBeHidden` and `.not.toBeAttached`.

A failure shows the locator, what was expected and the last value seen.

### Saving what passed as an output

`toHaveText`, `toContainText`, `toHaveValue` and `toHaveAttribute` can save the value that passed as an [output](/framework/write-tests/organise/#inputs-and-outputs). A `RegExp` saves its first group:

```ts
await expect(page.getByTestId("order")).toHaveText(/Order #(\d+)/, {
  output: "orderId",
});
```

Not with `.not`.

## The page: `expect(page)`

```ts
await expect(page).toHaveURL("/checkout");
await expect(page).toHaveURL(/\/orders\/\d+$/);
await expect(page).not.toHaveTitle(/Error/);
```

| Matcher                 | Passes when                                                       |
| ----------------------- | ----------------------------------------------------------------- |
| `toHaveURL(expected)`   | The URL equals or matches. A path like `/checkout` uses `baseURL` |
| `toHaveTitle(expected)` | The title equals or matches                                       |

To wait for a URL without checking it, use [`page.waitForURL`](/framework/write-tests/pages/#waiting-for-the-url).

## Plain values: `expect(value)`

These check once, straight away.

```ts
expect(items).toEqual(["a", "b"]);
expect(count).toBeGreaterThan(0);
expect(user).toMatchObject({ id: expect.any(Number), name: "Sam" });
expect(() => parse("{")).toThrow(/Unexpected/);
```

| Matcher                                       | Passes when                   |
| --------------------------------------------- | ----------------------------- |
| `toBe`                                        | The same value                |
| `toEqual`                                     | Deeply equal                  |
| `toMatchObject(subset)`                       | Has at least these properties |
| `toContain`, `toContainEqual`                 | A list or string contains it  |
| `toMatch`                                     | A string contains or matches  |
| `toBeTruthy`, `toBeFalsy`                     | Truthy or falsy               |
| `toBeNull`, `toBeUndefined`, `toBeDefined`    | As named                      |
| `toBeGreaterThan`, `toBeLessThan` (`OrEqual`) | Number comparisons            |
| `toBeCloseTo(number, digits?)`                | Nearly equal                  |
| `toHaveLength(n)`                             | Has this length               |
| `toBeInstanceOf(Class)`                       | An instance of the class      |
| `toThrow(expected?)`                          | The function throws           |

`.not` works for each. Unlike Jest, `toEqual` doesn't ignore properties that are `undefined`; use `toMatchObject` for that.

### Asymmetric matchers

Placeholders inside `toEqual`, `toMatchObject` and `toContainEqual`:

| Matcher                         | Matches                                    |
| ------------------------------- | ------------------------------------------ |
| `expect.any(Class)`             | Any instance, such as `expect.any(Number)` |
| `expect.anything()`             | Anything but `null` and `undefined`        |
| `expect.stringContaining(text)` | A string containing `text`                 |
| `expect.stringMatching(re)`     | A string matching `re`                     |
| `expect.arrayContaining(items)` | An array with these items, any order       |
| `expect.objectContaining(obj)`  | An object with these keys                  |

### Retrying: `expect.poll` and `toPass`

`expect.poll(fn)` calls `fn` until the check passes:

```ts
await expect.poll(() => readQueueLength(), { timeout: 10_000 }).toBeLessThan(5);
```

Options: `timeout`, `intervals` (default `[100, 250, 500, 1000]` ms) and `message`.

`toPass` repeats a block until it stops throwing:

```ts
await expect(async () => {
  await expect(page.getByTestId("total")).toHaveText("$12");
  expect(await readBackend()).toMatchObject({ paid: true });
}).toPass({ timeout: 10_000 });
```

Its default timeout is 0 (one try), as in Playwright, so give a `timeout`.

## Failures

A failed check reports the matcher, the expected and actual values and the locator, in the console and in the report.
