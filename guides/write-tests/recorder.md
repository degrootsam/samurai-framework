---
title: "Recorder"
description: "The recorder: its toolbar, assertions, files, and the code it writes"
---

Record a test by using your site. Each action becomes a step in an ordinary spec file.

```sh
npx samurai record login "signs in" -e staging
```

Stop with **Stop** in the toolbar, Ctrl+C or by closing the window. Options are in [Command line](/framework/reference/cli/#samurai-record-spec). New to it? Start with [Record a test](/framework/get-started/record/).

With a [`webServer`](/framework/reference/configuration/#web-server) in your config, the recorder starts your app first when it isn't running yet, and stops it when you stop.

## What it records

| You…                       | Step                                                             |
| -------------------------- | ---------------------------------------------------------------- |
| click something            | `click`                                                          |
| click a checkbox or radio  | `check` or `uncheck`                                             |
| choose an option           | `selectOption`                                                   |
| type into a field          | one `fill` with the whole text                                   |
| press Enter, Tab or Escape | `press`                                                          |
| type a password            | `fill(secrets.<FIELD_NAME>)`. The value is never written down    |
| Alt+click an element       | a check on it, such as `toHaveText`                              |
| pick or drop files         | `setInputFiles` or `dropFiles`, with the files saved in `files/` |
| go to another page         | `goto`, or a wait when your action caused it                     |

Each element gets the most stable locator that finds only it (test id, role and name, label, text, CSS), plus up to two fallbacks.

## The toolbar

A small toolbar sits at the top right of the page while you record. Clicks on it are never recorded, and the page can't read it.

| Control       | Does                                                                       |
| ------------- | -------------------------------------------------------------------------- |
| Grip          | Drag to move the toolbar                                                   |
| Chevron       | Collapse it to a small chip. Recording goes on                             |
| Pause, Resume | Stop and start recording. On resume, it offers a step for the new page     |
| Assert        | Check an element. See [Assert](#assert)                                    |
| Page          | Check the page's URL or title. See [Page](#page)                           |
| Output        | Save an element's text as an output. See [Save as output](#save-as-output) |
| Store a value | Keep a value for later steps. See [Store a value](#store-a-value)          |
| Insert        | Type a variable, secret or input. See [Insert](#insert)                    |
| Wait          | Until the page settles, or for N seconds                                   |
| Screenshot    | Add a step that takes a screenshot when the test runs                      |
| Stop          | End the recording                                                          |

Esc or a click outside closes a panel.

### Assert

Press Assert and click an element. Pick what must be true:

| Matcher       | Step              |
| ------------- | ----------------- |
| Visible       | `toBeVisible`     |
| Has text      | `toHaveText`      |
| Contains text | `toContainText`   |
| Has value     | `toHaveValue`     |
| Has attribute | `toHaveAttribute` |
| Count         | `toHaveCount`     |
| Hidden        | `toBeHidden`      |
| Enabled       | `toBeEnabled`     |
| Checked       | `toBeChecked`     |
| Has class     | `toHaveClass`     |
| Has CSS       | `toHaveCSS`       |

Tick **Not** for the opposite. Alt+click is the one-click shortcut.

### Save as output

Press Output and click an element. Give a name and, optionally, a pattern such as `Order #(\d+)`. It records:

```ts
await outputs.save("orderId", page.getByTestId("order"), /Order #(\d+)/);
```

The name is added to the test's `outputs`. An element that shows a secret can't be an output.

### Store a value

Press Store a value and click an element. Choose Text, Value, Attribute, URL or Title, and a name. Later steps of the same test can use it:

```ts
const total =
  (await page.getByTestId("order-total").innerText())?.match(
    /(\d+[.,]\d+)/,
  )?.[1] ?? "";
const orderId =
  (await page.getByRole("article").getAttribute("data-order-id")) ?? "";

await page.getByLabel("Amount").fill(total);
await page.goto(`/orders/${orderId}`);
```

A stored value lives in its own test. To pass a value to later tests, [save it as an output](#save-as-output).

### Page

Check the page's URL or title. The URL is filled in relative to `baseURL`, so the test passes on every environment.

### Insert

Click into a field, then press Insert. Pick a variable, secret or input of the test:

| Pick       | Recorded as            |
| ---------- | ---------------------- |
| a variable | `fill(env.<name>)`     |
| a secret   | `fill(secrets.<NAME>)` |
| an input   | `fill(inputs.<name>)`  |

You can add one on the spot:

| Kind     | Saved to                                              |
| -------- | ----------------------------------------------------- |
| Variable | `environments.<env>.variables` in `samurai.config.ts` |
| Secret   | `.env.<env>`                                          |
| Input    | the test's `inputs`                                   |

Secret values never reach the page.

### When the toolbar can't load

If a page blocks the toolbar, recording goes on. Alt+click still adds checks.

## Files

Files you pick or drop are saved in `files/` (`filesDir` in the config) and committed with your tests.

- A file keeps its name. The same file twice is saved once.
- Files over 50 MB aren't saved. Add them yourself, or use [`generatedFile`](/framework/write-tests/act/#generatedfile).
- You're warned when `files/` is ignored by git, because CI won't have the files.

## Limits

Not recorded yet:

- multiple selects;
- arrow keys and shortcuts;
- hover, double click and drag;
- typing in rich text editors;
- dialogs;
- anything inside iframes.

A modal on the page can cover the toolbar: close it, or use Alt+click.
