---
title: "Recorder"
description: "The recorder: its toolbar, assertions, files, and the code it writes"
---

Record a test by using your site. The recorder writes each action as a step in an ordinary spec file.

```sh
npx samurai record login "signs in" -e staging
```

Stop with **Stop** in the toolbar, with Ctrl+C or by closing the window. Every option is in [Command line](/framework/reference/cli/#samurai-record-spec). New to it? Start with [Record a test](/framework/get-started/record/).

## What it records

| You…                           | Step                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| click something                | `click`, on the nearest interactive element (a label click records its control)                                                                                                                                                                                                                                      |
| click a checkbox or radio      | `check` or `uncheck`, by the state the click leaves. A radio is always `check`                                                                                                                                                                                                                                       |
| choose an option in a select   | `selectOption` with `{ value }` (else `{ label }`, else `{ index }`), taking the place of the click that opened the select. A `<select multiple>` is not recorded                                                                                                                                                    |
| type into a field              | one `fill`, rewritten (`replace`) as the text grows; the focus click is dropped                                                                                                                                                                                                                                      |
| press Enter, Tab or Escape     | `press`, after the `fill` it follows. Typing in the same field afterwards is a **new** `fill`, so a todo list that clears its field on Enter records every item. Enter on a button or link is the click it causes, Enter in a textarea is typing, and Shift+Tab or a key with Ctrl, Alt or Meta held is not recorded |
| type into a password field     | `fill` with `secrets.<FIELD_NAME>`. The value never leaves the page                                                                                                                                                                                                                                                  |
| Alt+click an element           | `expect`, which the page never sees as a click: `toHaveValue` for fields, `toHaveText` for text up to 100 characters, `toContainText` beyond, `toBeVisible` for no text. The element under the pointer is outlined while Alt is held                                                                                 |
| pick files in a file input     | `setInputFiles` with the files stored in `files/` (see [Files](#files)). A click that opened the picker is replaced by this step; a cancelled picker removes the click                                                                                                                                               |
| drop files on the page         | `dropFiles` on the element they landed on, with the files stored in `files/`                                                                                                                                                                                                                                         |
| navigate right after an action | `waitForNetworkIdle`                                                                                                                                                                                                                                                                                                 |
| navigate on their own          | `goto` (relative to `baseURL` when the URL is inside it)                                                                                                                                                                                                                                                             |
| use the toolbar                | See [The toolbar](/framework/write-tests/recorder/#the-toolbar)                                                                                                                                                                                                                                                      |

For every element the recorder tries locators in order of stability — test id, role and accessible name, label, text, `#id`, `[name]` or `[placeholder]` CSS, and finally an absolute XPath — and keeps only candidates that match exactly **one** element, the one the person used. The best becomes the primary locator and up to two more become its `withFallbacks`. An element that no candidate identifies is skipped with a warning.

## The toolbar

While you record, a small toolbar sits at the top right of the page. It stays out of the page's reach: the page's scripts cannot read or drive it, and what you do on it is never recorded as a click. Add a secret only on a page you trust, because keys you type on the first page of a recording can still reach listeners that page had already set.

| Control       | What it does                                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grip          | Drag it to move the rail anywhere in the window. It stays fully inside the window and keeps its spot across page loads                                     |
| Chevron       | Collapses the rail to a chip ("Rec · 7 steps"). Recording continues, and the chip can still be dragged                                                     |
| Pause         | Nothing you do is recorded, navigations included. The rail says "Paused" and "Nothing you do now is recorded."                                             |
| Resume        | Records again. When the page changed while paused, the rail asks "Add a step that opens this page?": Yes writes a `goto`, No adds nothing                  |
| Assert        | Click an element, then choose a matcher. See below                                                                                                         |
| Page          | Assert the page's URL (relative to `baseURL`) or title. See below                                                                                          |
| Output        | Click an element, then save its text as an output of the test. See [Save as output](#save-as-output)                                                       |
| Store a value | Click an element, then store its text, value or an attribute, or the page's URL or title, for later steps of the test. See [Store a value](#store-a-value) |
| Insert        | Types a variable, secret or input into the field you had focused. See below                                                                                |
| Wait          | "Until the page settles" (`waitForNetworkIdle`, "No requests for 500 ms") or "For N seconds" (0.1 to 60, default 2; `waitForTimeout`)                      |
| Screenshot    | A name (prefilled `screenshot-<n>`) and "Visible part" or "Whole page". Nothing is captured while recording; the step takes it when the test runs          |
| Stop          | Ends the recording, as closing the window does. An open panel is dropped                                                                                   |

Wait and Screenshot show a toast ("Wait step added", "Screenshot step added"). While paused, Assert, Output, Insert, Wait and Screenshot are disabled; Stop is not. Esc, or a click outside a panel, closes it without adding a step.

### Assert

Press Assert; the rail says "Click an element · Esc cancels" and outlines the element under the pointer. The click does not reach the page. A panel opens beside the element with its best locator and these matchers:

| Matcher       | Step              | Notes                                                                                                              |
| ------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| Visible       | `toBeVisible`     |                                                                                                                    |
| Has text      | `toHaveText`      | The value is editable                                                                                              |
| Contains text | `toContainText`   | The value is editable                                                                                              |
| Has value     | `toHaveValue`     | For fields                                                                                                         |
| Has attribute | `toHaveAttribute` | Lists the element's attributes (the first 20) with their values                                                    |
| Count         | `toHaveCount`     | Offers up to three locators that match more than one element, with their counts                                    |
| Hidden        | `toBeHidden`      | Always offered                                                                                                     |
| Enabled       | `toBeEnabled`     | For form controls, buttons and elements with `aria-disabled`                                                       |
| Checked       | `toBeChecked`     | For checkboxes, radios and `role` checkbox/radio/switch or `aria-checked`                                          |
| Has class     | `toHaveClass`     | When the element has a class; prefilled with it                                                                    |
| Has CSS       | `toHaveCSS`       | A property name (default `color`) and its computed value, re-read when the name changes; an empty value is refused |

The first choice follows the Alt+click rule above. The Not checkbox writes `.not`. "This element can't be identified uniquely" appears when no locator matches only that element. Alt+click still works as the one-click shortcut.

### Save as output

Press Output and click an element, as for Assert. The "Save as output" panel shows the element's text, a Name, an optional Pattern (a regular expression, such as `Order #(\d+)`) and what would be saved: the pattern's first group, else its whole match, else the whole text. Save records `await outputs.save("<name>", <locator>, /<pattern>/);` and adds the name to the test's `outputs`.

It refuses a name `test()` would reject (`name: use letters, digits and _`, or `name: "status" is reserved`), a pattern that is not valid or doesn't match the text, an element with no text when there is no pattern (`the element has no text`), and an element whose text shows a secret (`this element shows a secret; it can't be an output`).

### Store a value

Press Store a value and click an element. The panel shows the element's locator ("From …"), a Store choice (Text, Value, Attribute, URL or Title), the attribute for Attribute, a Name and an optional Pattern with what it matches ("Pattern matches: 59,90": its first group, else its whole match). Store records a plain `const` that later steps of the same test can use:

```ts
const total =
  (await page.getByTestId("order-total").innerText())?.match(
    /(\d+[.,]\d+)/,
  )?.[1] ?? "";
const orderId =
  (await page.getByRole("article").getAttribute("data-order-id")) ?? "";
const returnUrl = await page.url();

await page.getByLabel("Amount").fill(total);
await expect(page.getByRole("heading")).toContainText(total);
await page.goto(`/orders/${orderId}`);
```

The step codec reads a stored value in a `fill`, as the text of `toHaveText`, `toContainText`, `toHaveValue`, `toHaveAttribute`, the other text checks, `toHaveURL` and `toHaveTitle`, and in a `goto` URL written as a template. A name is letters, digits and `_`, starting with a letter, and can't be a name the test already uses (`page`, `expect`, `env`, …). A stored value lives only in its own test; to hand a value to later tests, [save it as an output](#save-as-output).

### Page

Page opens a panel to assert on the page itself rather than an element: "URL" or "Title", the Not checkbox, and Add, writing `await expect(page).toHaveURL(...)` or `toHaveTitle(...)`. The URL is prefilled **relative to the recording's `baseURL`** (path, query and hash) when that resolves back to exactly the current URL, so the same test passes on every environment; otherwise it is the full URL. The title is prefilled with the page's title. Both values can be edited before Add; an empty value is refused.

### Insert

Insert types into the text field that had focus before you opened it. With none, the panel says "Click into a field first". It lists the variables of the recording's environment (with their values), its secrets (names only; a value shows as `••••••`, a missing one as "not set") and, from 0.21.0, the test's inputs (with their defaults). The list has a filter.

- A variable is typed into the field and recorded as `fill(env.<name>)`; a secret as `fill(secrets.<NAME>)`. Even when the page re-renders the field on every input, exactly one such `fill` is recorded.
- A step that reads `env` or `secrets` adds it to the test's parameters (`async ({ page, env }) =>`) when it isn't there yet. Parameters that can't take it, a plain name such as `async (fixtures) =>` or a `...rest`, are left as they are.
- The secrets listed are those with a value (`.env.<environment>` or a `SAMURAI_SECRET_*` variable) plus the `secrets.X` names the recorded spec file already reads. Other spec files are not scanned.
- An input is typed as its default and recorded as `fill(inputs.<name>)`. "+ Add input" (or the Input choice in the form) takes a name and a default value: "Save and insert" types the value, records the `fill` and declares the input in the test's `inputs` with that default. Nothing is written to the project. A name `test()` would reject is refused as in [Save as output](#save-as-output).
- Picking a secret that is not set opens the form to set it.
- "+ Add variable" and "+ Add secret" (with the filter as the name) open a form: Name, and the value in the environment. "Save and insert" writes it, types it into the field and records the `fill`.
- If the field can't be typed into, a toast says "Couldn't type into that field". For "Save and insert" the value is written first: the toast then says "Saved X, but couldn't type into that field", and the variable or secret stays in the project. Only an element that can't be identified uniquely ("This element can't be identified uniquely") stops the write.
- A secret's value never goes to the page: the toolbar gets secret names and whether they are set. A value you type into the New secret form stays in the toolbar too (see below).

Where an added value goes:

| Kind     | Written to                                            | Notes                                                                                                  |
| -------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Variable | `environments.<env>.variables` in `samurai.config.ts` | A string. Other environments don't get it: add it there before running against them                    |
| Secret   | `SAMURAI_SECRET_<NAME>` in `.env.<env>`               | When `.env.<env>` is not git-ignored, the form warns `Add .env.<env> to .gitignore before committing.` |

A config that can't be edited automatically (for example, computed `environments`) gives an error that names the variable to add yourself. When the config has no `environments` object, the recording has no environment: Insert lists only secrets (read from and written to `.env.default`), and adding a variable is disabled with "This recording has no environment".

A secret added from the panel is in `RecordResult.secrets`, so the CLI's closing note about which `SAMURAI_SECRET_*` to set includes it.

### When the toolbar can't load

A page can fail to load the toolbar. The rail then shows nothing, the recorder reports `toolbar: false`, and the CLI prints "The toolbar couldn't load on this page. Alt+click still records assertions." Recording itself continues.

## Files

Files a person picks or drops are copied into one folder shared by the whole project: `files/` at the project root, or `filesDir` in `samurai.config.ts` (relative to the project folder). The steps point at them with project-relative paths, so a test runs from any directory and the files are committed with the tests.

- A file keeps the name it had when it was recorded, so the page sees the same name when the test runs. The same file again (same name, same size and SHA-256) is reused, not copied again. Another file whose name is already taken goes in a folder named after the first 8 characters of its content hash, for example `files/3fc4ccfe/a.png`. The same content under a different name is stored under that name. An existing file is never overwritten.
- Files over 50 MB are not stored. The step is still written, pointing at the path the file would have, and the person is told: the toolbar shows `<name> is <size>. Files over 50 MB aren't saved: add it to files/ yourself, or use a generated file.` until it is dismissed, `samurai record` prints the same line, and `RecordResult.missingFiles` lists them (as does `recordSpec`'s `onMissingFile`). A file that can't be read is handled the same way. Add the file to the folder before running the test, or use `generatedFile` (see [Act on elements](/framework/write-tests/act/#generatedfile)).
- While a file is being copied the toolbar shows `Saving <name>…`. Stopping the recording finishes the transfers already started.
- When the folder is git-ignored, `samurai record` prints `files/ is ignored by git; CI won't have these files.` (`RecordResult.filesIgnored`). The first time files are stored, it says `Recorded files are stored in files/ and committed with your tests.` (`RecordResult.firstFiles`).
- Events the person did not cause (a script calling `click()` or dispatching a `drop`) are ignored: only trusted events are recorded. The one exception is a hint: a page's own `input.click()` on a file input also counts as "the click that opened the picker", but it can only replace or remove the last recorded step, and only within 1 s of it. Nothing is recorded while paused.

## Limits

Not recorded yet: multiple selects, other key presses (arrows, shortcuts), hover (it is a step the codec reads, but a pointer passing over things says nothing about intent), double clicks (they record as two clicks), drag, contenteditable typing and dialogs. The recorder and the toolbar cover top-level documents only: clicks inside iframes are not recorded and the toolbar is not shown in them. A modal dialog the page opens can cover the toolbar (a known limitation): close it, or use Alt+click and the keyboard. One recorder per page at a time. Recording uses a browser window of its own.
