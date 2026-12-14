---
title: "Find elements"
description: "Locators and selectors: by role, label, text, test id, CSS or XPath, with filters and fallbacks"
---

A locator describes how to find an element. It is lazy: nothing is searched when you create one, and the search is repeated on every action, so a locator keeps working when the page re-renders.

```ts
const save = page.getByRole("button", { name: "Save" });
await save.click();
```

## Ways to find elements

Available on `page` and on every locator (on a locator they search inside its matches).

| Method                                  | Finds                                                                                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getByRole(role, options?)`             | Elements with an ARIA role, optionally with an accessible name and state (see [Roles](#roles))                                                                                         |
| `getByLabel(text, options?)`            | Form controls whose `<label>` (`for=` or wrapping), `aria-labelledby` or `aria-label` matches                                                                                          |
| `getByText(text, options?)`             | The innermost elements whose text matches                                                                                                                                              |
| `getByPlaceholder(text, { exact? })`    | Elements whose `placeholder` attribute matches                                                                                                                                         |
| `getByAltText(text, { exact? })`        | Elements whose `alt` attribute matches (images, areas, image inputs)                                                                                                                   |
| `getByTitle(text, { exact? })`          | Elements whose `title` attribute matches                                                                                                                                               |
| `getByTestId(id)`                       | Elements whose `data-testid` attribute equals `id`                                                                                                                                     |
| `getByCss(selector)`                    | Elements matching a CSS selector                                                                                                                                                       |
| `locator(selector, { has?, hasText? })` | Elements matching a CSS selector or an XPath, told apart by the string (see [CSS or XPath](#css-or-xpath)); the options filter the matches like [`filter()`](#narrowing-and-combining) |

`getByText`, `getByLabel`, `getByPlaceholder`, `getByAltText` and `getByTitle` take a string or a `RegExp`. A `RegExp` is tested on the text as written (its `g` and `y` flags are dropped) and ignores `exact`.

### Exact or loose

A string is matched in full and case-sensitively, after collapsing whitespace, so `getByText("Save")` does not match "Save draft". Pass `exact: false` for a case-insensitive substring match with whitespace normalised:

```ts
page.getByText("Save"); // "Save", not "Save draft" and not "save"
page.getByText("save", { exact: false }); // "Save", "Save draft", "SAVE"
page.getByLabel(/^e-?mail$/i); // a RegExp
```

This is the one deliberate difference from Playwright, whose default is the loose match. `exact` defaults to `true` here so that locators written before it existed keep matching what they matched. The same `exact` option exists on `getByRole`'s `name`. `getByText` and `getByLabel` also take `{ match: "full" | "partial", ignoreCase: boolean }`, which `exact` sets for you (`exact: false` is `partial` plus `ignoreCase`); give them explicitly to mix the two, for example `{ match: "partial" }` for a case-sensitive substring.

Empty strings are rejected with a `TypeError`.

### CSS or XPath

`locator(selector)` reads the string as CSS or as XPath:

- A string starting with `//`, `/`, `(`, `..` or `./`, or with `xpath=`, is XPath.
- A string starting with `css=` is CSS, and so is anything else: `page.locator("h1")`, `page.locator("input[name='email']")`, `page.locator("a, button")`.
- A bare string that cannot be CSS stays XPath, so locators written as relative XPath keep working: one with `@`, `/` or `::` in it, a function call (`text()`) or a positional predicate (`li[2]`, `li[last()]`). Text inside quotes does not count, so `a[href^='/docs']` is CSS. Recorded absolute paths (`/html/body/...`) are unchanged.

A bare tag name such as `h1` was an XPath before and is CSS now; it shows as `css=h1` in error messages. Write `css=` or `xpath=` in front when you want to be explicit. A relative XPath (`button[@type='submit']`) gets a leading `//`.

### Roles

```ts
page.getByRole("button", { name: "Save" });
page.getByRole("link", { name: /docs/i });
page.getByRole("heading", { level: 2 });
page.getByRole("checkbox", { name: "Remember me", checked: true });
```

| Option          | Meaning                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `name`          | The accessible name: a string (full, case-sensitive unless `exact: false`) or a `RegExp`                 |
| `exact`         | `false` makes a string `name` a case-insensitive substring; ignored for a `RegExp`                       |
| `level`         | The heading level: `h1` to `h6`, else `aria-level`                                                       |
| `checked`       | `true`, `false` or `"mixed"`, from the element's own state or `aria-checked`                             |
| `pressed`       | `true`, `false` or `"mixed"`, from `aria-pressed`                                                        |
| `expanded`      | From `aria-expanded` (or an open `<details>`)                                                            |
| `selected`      | An `<option>`'s state, or `aria-selected`                                                                |
| `disabled`      | Disabled by `disabled` (also through a disabled `<fieldset>`) or by `aria-disabled` on it or an ancestor |
| `includeHidden` | Also match elements that are not rendered or are hidden from assistive technology. Default `false`       |

A bad option value is a `TypeError` (`getByRole(): level must be a positive integer`).

How the search runs depends on the options:

- `getByRole(role)` and `getByRole(role, { name: "string" })` use the browser's accessibility locator, so the browser's own accessibility tree decides. The two browsers differ for hidden elements: Firefox leaves out elements hidden with `aria-hidden`, Chrome's locator also returns them.
- Anything richer (a `RegExp` name, `exact: false`, a state option, `includeHidden`) is a search in the page, the same in both browsers. It works out the role from the `role` attribute, else from a table of implicit roles, and compares the accessible name it computes (the same one `accessibleName()` reads). Elements that are not rendered or sit under `aria-hidden="true"` are skipped unless `includeHidden` is set.

The page-side search is a simplified version of the accessibility rules, not a copy of the browser's tree. The role table covers the common HTML elements (a subset of HTML-AAM), and the name computation has no shadow DOM or slot flattening, no `aria-owns` and none of the `<details>` / `<summary>` rules. If a name does not match the way the browser reports it, compare with `await locator.accessibleName()`, or use the plain form of `getByRole`.

## Chaining

Each step searches inside the previous step's matches:

```ts
const form = page.locator("//form[@id='signup']");
await form.getByLabel("Email").fill("a@example.com");
await form.getByRole("button").click(); // the button inside that form
```

In a chained XPath, `//x` and `x` both mean "x inside the parent".

## Picking one of many

An action works on the **first** match. To pick another one:

```ts
const rows = page.getByCss("table tr");
await rows.first().click();
await rows.last().click();
await rows.nth(2).click(); // 0-based
await rows.nth(-2).click(); // from the end: the second to last
```

`nth(i)` counts in document order and matches nothing when `i` is out of range. To work with every match:

```ts
const count = await rows.count();
for (const row of await rows.all()) {
  // one locator per element, in document order
  console.log(await row.textContent());
}
```

`all()` pins each locator to the element that matched at that moment.

## Narrowing and combining

`filter` keeps the matches that pass its tests, in their order. Give at least one of:

| Option       | Keeps the elements                                                         |
| ------------ | -------------------------------------------------------------------------- |
| `hasText`    | whose text contains the string, or matches the `RegExp`                    |
| `hasNotText` | whose text does not                                                        |
| `has`        | that contain a match of the locator, which is searched inside each element |
| `hasNot`     | that contain no match of the locator                                       |

```ts
await page
  .locator("li")
  .filter({ hasText: "paid", has: page.getByRole("button") })
  .first()
  .click();

// the same, as options of locator()
page.locator("li", { hasText: /order #\d+/ });
```

A string `hasText` is a case-insensitive substring with whitespace collapsed; a `RegExp` is tested on the text as written. That is not what `getByText` does with a string (a full, case-sensitive match): `filter` follows Playwright here and `getBy*` keeps its own rule.

`and` and `or` combine two locators of the same page:

```ts
const save = page.getByRole("button").and(page.getByText("Save"));
const field = page.getByLabel("Email").or(page.getByLabel("E-mail"));
```

`and` keeps the elements both locators match, in the first locator's order. `or` returns the elements either one matches, in document order, each once. Both locators must belong to the same page, and a locator with [fallbacks](#fallback-locators) cannot be an operand of `and` or `or`, nor the locator given to `has` or `hasNot`; they throw a `TypeError` that says so.

## Fallback locators

`withFallbacks` tries the primary locator first and, whenever it matches nothing, each fallback in order. The first one with a match wins:

```ts
const save = page
  .getByTestId("save")
  .withFallbacks(
    page.getByRole("button", { name: "Save" }),
    page.getByText("Save"),
  );

await save.click();
console.log(save.matchedBy); // { index: 1, selector: 'role=button[name="Save"]' }
```

- It is evaluated on every poll, so the primary is preferred again as soon as it matches.
- `matchedBy` says which locator matched last (`0` is the primary), or `undefined` when nothing matched. A self-healing layer can use it to notice that the primary has gone stale.
- A chained step on a locator with fallbacks applies to every alternative: `save.getByCss("span")` means "span inside the primary, or inside any fallback".
- Error messages name every alternative: `testid="save" or role=button[name="Save"]`.

## Strict mode

By default an action or a read uses the first match when a locator matches several elements. Strict mode makes it an error instead, which catches a locator that is less specific than you thought:

```ts
// samurai.config.ts
export default defineConfig({ use: { strictSelectors: true } });
```

```ts
page.setStrictSelectors(true); // for this page; `undefined` goes back to the config
await page.locator("li").strict().click(); // one locator, on or off whatever the page says
await page.locator("li").strict(false).click();
```

With strict mode on, `click`, `fill`, `textContent`, `isVisible` and the other actions and reads throw `click(): strict mode violation, 3 elements match css=li`. Narrow the locator with `first()`, `nth()`, `filter()` or a more specific query. Steps added to a strict locator stay strict. It is off unless you turn it on; the first of `locator.strict()`, `page.setStrictSelectors()` and `use.strictSelectors` that is set decides. A locator asks once, at its first action or read, and keeps the answer: `page.setStrictSelectors()` reaches locators made afterwards and earlier ones that have not run anything yet.

Strict mode leaves `count()`, `all()` and `elements()` alone, since they are meant to see every match, and it does not throw for the result of `first()` or `nth()`, which is one element by definition.

## Errors

- **`ActionTimeoutError`**: the element didn't become actionable in time. The message names the failing checks (`visible`, `stable`, `hit target`, …) and, for a covered element, what covers it.
- **`InvalidSelectorError`**: the browser rejected the CSS or XPath. Thrown at once, not retried.
- **`UnsupportedOperationError`**: the browser doesn't implement that kind of locator (for example `getByRole` on a browser without the accessibility locator).

## Web components and iframes

Every locator also searches inside open shadow roots, so the parts of web components are found like any other element: `page.getByRole("button", { name: "Pay now" })` finds the button inside a `<pay-button>` component. Matches stay in document order. An XPath does not cross into a shadow root, and a closed shadow root cannot be reached.

An iframe holds another document, so its elements are found through `frameLocator`, also when the frame shows another site (an embedded payment form):

```ts
const card = page.frameLocator("#payment");
await card.getByLabel("Card number").fill("4242 4242 4242 4242");
await card.getByRole("button", { name: "Pay" }).click();

// The same frame, found by a locator; and a frame inside a frame
await page
  .getByTitle("Payment")
  .contentFrame()
  .getByLabel("Card number")
  .fill("4242");
await page
  .frameLocator("#outer")
  .frameLocator("iframe")
  .getByText("Done")
  .waitFor();
```

`frameLocator(selector)` takes a CSS selector or an XPath of the iframe element and has the same `getBy*` methods and `locator()` as the page. The iframe is found again on every search, so a frame that loads late or reloads is waited for like any element. The step codec, the editor and the AI agent read and write `page.frameLocator(...)` steps.

## Scope and limits

Locators search the top-level document, its open shadow roots and, through `frameLocator`, iframes. The recorder does not record inside iframes yet.
