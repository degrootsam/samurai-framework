---
title: "Find elements"
description: "Locators and selectors: by role, label, text, test id, CSS or XPath, with filters and fallbacks"
---

A locator describes how to find an element. It searches again on every action, so it keeps working when the page re-renders.

```ts
const save = page.getByRole("button", { name: "Save" });
await save.click();
```

## Ways to find elements

On `page`, and on any locator to search inside it:

| Method                                  | Finds                                                       |
| --------------------------------------- | ----------------------------------------------------------- |
| `getByRole(role, options?)`             | Elements by ARIA role and name. See [Roles](#roles)         |
| `getByLabel(text, options?)`            | Form fields by their label                                  |
| `getByText(text, options?)`             | Elements by their text                                      |
| `getByPlaceholder(text, { exact? })`    | Fields by placeholder                                       |
| `getByAltText(text, { exact? })`        | Images by alt text                                          |
| `getByTitle(text, { exact? })`          | Elements by `title`                                         |
| `getByTestId(id)`                       | Elements by `data-testid`                                   |
| `getByCss(selector)`                    | Elements by CSS selector                                    |
| `locator(selector, { has?, hasText? })` | Elements by CSS or XPath. See [CSS or XPath](#css-or-xpath) |

Text methods take a string or a `RegExp`.

### Exact or loose

A string matches the whole text, case-sensitively. `getByText("Save")` doesn't match "Save draft". Add `exact: false` for a loose match:

```ts
page.getByText("Save"); // "Save" only
page.getByText("save", { exact: false }); // "Save", "Save draft", "SAVE"
page.getByLabel(/^e-?mail$/i); // a RegExp
```

This differs from Playwright, where loose is the default.

### CSS or XPath

`locator(selector)` reads the string as CSS or XPath:

- Starting with `//`, `/`, `(`, `..`, `./` or `xpath=`: XPath.
- Starting with `css=`, or anything else: CSS.

Write `css=` or `xpath=` in front to be explicit.

### Roles

```ts
page.getByRole("button", { name: "Save" });
page.getByRole("link", { name: /docs/i });
page.getByRole("heading", { level: 2 });
page.getByRole("checkbox", { name: "Remember me", checked: true });
```

| Option          | Meaning                                    |
| --------------- | ------------------------------------------ |
| `name`          | The accessible name: a string or `RegExp`  |
| `exact`         | `false` for a loose name match             |
| `level`         | Heading level                              |
| `checked`       | `true`, `false` or `"mixed"`               |
| `pressed`       | `true`, `false` or `"mixed"`               |
| `expanded`      | `true` or `false`                          |
| `selected`      | `true` or `false`                          |
| `disabled`      | `true` or `false`                          |
| `includeHidden` | Also find hidden elements. Default `false` |

If a name doesn't match, check what the element reports with `await locator.accessibleName()`.

## Chaining

Each step searches inside the previous one:

```ts
const form = page.locator("//form[@id='signup']");
await form.getByLabel("Email").fill("a@example.com");
await form.getByRole("button").click();
```

## Picking one of many

An action uses the **first** match. To pick another:

```ts
const rows = page.getByCss("table tr");
await rows.first().click();
await rows.last().click();
await rows.nth(2).click(); // 0-based
await rows.nth(-2).click(); // second to last
```

For every match:

```ts
for (const row of await rows.all()) {
  console.log(await row.textContent());
}
```

## Narrowing and combining

`filter` keeps the matches that pass:

| Option       | Keeps elements                      |
| ------------ | ----------------------------------- |
| `hasText`    | whose text contains or matches      |
| `hasNotText` | whose text doesn't                  |
| `has`        | that contain a match of the locator |
| `hasNot`     | that don't                          |

```ts
await page
  .locator("li")
  .filter({ hasText: "paid", has: page.getByRole("button") })
  .first()
  .click();
page.locator("li", { hasText: /order #\d+/ }); // the same options on locator()
```

`hasText` is a loose, case-insensitive match, as in Playwright.

`and` and `or` combine two locators:

```ts
const save = page.getByRole("button").and(page.getByText("Save"));
const field = page.getByLabel("Email").or(page.getByLabel("E-mail"));
```

## Fallback locators

`withFallbacks` tries the main locator first and each fallback when it finds nothing:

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

`matchedBy` tells which one matched (`0` is the main one), so you can spot a locator that went stale.

## Strict mode

By default several matches use the first. Strict mode makes that an error, to catch a locator that is too loose:

```ts
// samurai.config.ts
export default defineConfig({ use: { strictSelectors: true } });
```

```ts
page.setStrictSelectors(true); // this page
await page.locator("li").strict().click(); // one locator
```

Narrow the locator with `first()`, `nth()`, `filter()` or a better query. `count()` and `all()` are never strict.

## Errors

| Error                       | Means                                                  |
| --------------------------- | ------------------------------------------------------ |
| `ActionTimeoutError`        | The element wasn't ready in time. The message says why |
| `InvalidSelectorError`      | The CSS or XPath is invalid                            |
| `UnsupportedOperationError` | The browser doesn't support that kind of locator       |

## Web components and iframes

Locators search inside open shadow roots, so web components work like any other element.

Reach into an iframe with `frameLocator`, also for another site's frame such as a payment form:

```ts
const card = page.frameLocator("#payment");
await card.getByLabel("Card number").fill("4242 4242 4242 4242");
await card.getByRole("button", { name: "Pay" }).click();

// a frame inside a frame
await page
  .frameLocator("#outer")
  .frameLocator("iframe")
  .getByText("Done")
  .waitFor();
```

## Scope and limits

- Locators reach the page, open shadow roots and (with `frameLocator`) iframes.
- XPath doesn't cross into shadow roots. Closed shadow roots can't be reached.
- The recorder doesn't record inside iframes yet.
