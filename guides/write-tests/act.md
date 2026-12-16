---
title: "Act on elements"
description: "Click, type, press keys, select, check, hover and drag, with auto-waiting; read what an element shows"
---

Click, type, choose and drag on the elements you [found](/framework/write-tests/find/), or read what they show.

## Actions

Actions wait until the element is ready (visible, enabled, not moving, not covered). If it never is, the error says why.

| Action                       | Does                                                            |
| ---------------------------- | --------------------------------------------------------------- |
| `click()`                    | Clicks the element                                              |
| `dblclick()`                 | Double-clicks                                                   |
| `tap()`                      | Taps, as a touch screen would                                   |
| `hover()`                    | Moves the mouse onto it, for menus and tooltips                 |
| `fill(value)`                | Replaces the field's text. `""` clears it                       |
| `clear()`                    | Empties the field                                               |
| `pressSequentially(text)`    | Types key by key, without clearing first                        |
| `press(key)`                 | Presses a key or chord. See [Keys and chords](#keys-and-chords) |
| `check()`, `uncheck()`       | Checkboxes, radios and switches                                 |
| `setChecked(checked)`        | Checks or unchecks                                              |
| `selectOption(values)`       | Picks options in a `<select>`                                   |
| `focus()`, `blur()`          | Gives or removes focus                                          |
| `dragTo(target)`             | Drags onto another element. See [Drag and drop](#drag-and-drop) |
| `setInputFiles(files)`       | Sets the files of a file input. `[]` clears them                |
| `dropFiles(files)`           | Drops files on the element                                      |
| `dispatchEvent(type, init?)` | Fires an event. See [dispatchEvent](#dispatchevent)             |
| `screenshot()`               | A screenshot of the element                                     |

Every action takes these:

```ts
await button.click({ timeout: 10_000 }); // ms to keep trying; default 5000
await button.click({ force: true }); // skip the checks
await button.click({ timeout: 0 }); // check once, don't wait
```

### Click, hover and tap options

```ts
await button.click({ position: { x: 10, y: 5 } }); // from the top left; default the centre
await button.click({ button: "right" }); // "left", "middle" or "right"
await button.click({ clickCount: 3 });
await button.click({ delay: 200 }); // a long press
await row.click({ modifiers: ["Shift"] }); // "Alt", "Control", "ControlOrMeta", "Meta", "Shift"
```

`hover` and `tap` take `position` and `modifiers`.

### Keys and chords

```ts
await field.press("Enter");
await field.press("Control+a");
await field.press("ControlOrMeta+Enter"); // Meta on macOS, Control elsewhere
await field.press("Control++"); // the plus key itself
```

Named keys: `Enter`, `Escape`, `Tab`, `Backspace`, `Delete`, `Space`, `Insert`, `Home`, `End`, `PageUp`, `PageDown`, `F1` to `F12`, the arrows, `Control`, `Shift`, `Alt` and `Meta`. Anything else is a single character.

### Drag and drop

```ts
await page.getByText("Card 1").dragTo(page.getByTestId("done-column"));
await handle.dragTo(area, {
  sourcePosition: { x: 5, y: 5 },
  targetPosition: { x: 300, y: 200 },
  steps: 20,
});
```

HTML5 drag and drop (`draggable="true"`) works in both browsers. On Firefox the drop is simulated, so a page that accepts only real drops won't see it there.

### dispatchEvent

```ts
await page.getByTestId("card").dispatchEvent("dragstart");
await field.dispatchEvent("keydown", { key: "k" });
await widget.dispatchEvent("ping", { detail: 3 });
```

The event type picks the event class. It fires even on hidden elements. Use `click` for what a user does.

### Files

Paths are relative to the project folder:

```ts
await page.getByLabel("Avatar").setInputFiles("files/avatar.png");
await page.getByTestId("dropzone").dropFiles(["files/a.png", "files/b.png"]);
```

### generatedFile

`generatedFile` stands in for a big file you don't want in the repository. It's made at run time, the same every run, and removed afterwards.

```ts
import { generatedFile } from "@revektory/samurai-framework";

await page
  .getByLabel("Upload")
  .setInputFiles(
    generatedFile({ name: "huge.pdf", size: "60 MB", type: "application/pdf" }),
  );
```

## Checkboxes, radios and selects

```ts
await page.getByLabel("I accept the terms").check();
await page.getByRole("checkbox", { name: "News" }).setChecked(false);
await page.getByRole("switch", { name: "Dark mode" }).check({ trial: true }); // waits, doesn't click
```

- Works on native checkboxes and radios, and on `role=checkbox`, `radio` and `switch`.
- An element already in the right state is left alone.
- A radio can't be unchecked.

`selectOption` returns the values selected afterwards:

```ts
await page.getByLabel("Country").selectOption("Netherlands"); // a value or a label
await page.locator("select").selectOption({ index: 1 });
const chosen = await page
  .getByLabel("Toppings")
  .selectOption(["cheese", { label: "Olives" }]);
```

## Reading

These don't wait: they read the element as it is now. To wait for a value, use a [check](/framework/write-tests/check/).

| Method                        | Returns                                   |
| ----------------------------- | ----------------------------------------- |
| `textContent()`               | Trimmed text, or `null` if missing        |
| `innerText()`                 | The visible text                          |
| `innerHTML()`                 | The markup inside                         |
| `allTextContents()`           | The text of every match                   |
| `allInnerTexts()`             | The visible text of every match           |
| `inputValue()`                | The value of an input, textarea or select |
| `getAttribute(name)`          | An attribute, or `null`                   |
| `boundingBox()`               | `{ x, y, width, height }`, or `null`      |
| `isVisible()`, `isHidden()`   | Whether it shows                          |
| `isEnabled()`, `isDisabled()` | Whether it's enabled                      |
| `isEditable()`                | Whether it accepts typing                 |
| `accessibleName()`            | Its accessible name                       |
| `accessibleDescription()`     | Its accessible description                |
| `count()`                     | How many elements match                   |

Unlike Playwright, `textContent()` trims, and a missing element returns `null` instead of waiting.

## Waiting for state

```ts
await spinner.waitFor({ state: "hidden", timeout: 10_000 });
```

States: `"visible"` (default), `"hidden"`, `"attached"`, `"detached"`.

## Running code on the element

```ts
const id = await page.getByTestId("row").evaluate((el) => el.dataset.id);
const labels = await page
  .locator("li")
  .evaluateAll((els) => els.map((el) => el.textContent));
```

- `evaluate` runs on one element; `evaluateAll` on every match.
- Pass one argument after the function. The function runs in the page, so it can't see your test's variables.
- See [Running code in the page](/framework/write-tests/pages/#running-code-in-the-page) for what can come back, and the [note on `tsx`](/framework/write-tests/pages/#functions-under-tsx).

## Keyboard and mouse

For what no single element owns, such as shortcuts or drawing on a canvas:

```ts
await page.keyboard.press("Control+a");
await page.keyboard.type("hello", { delay: 50 });
await page.keyboard.down("Shift");
await page.keyboard.up("Shift");
await page.keyboard.insertText("pasted text");

await page.mouse.move(100, 200, { steps: 10 });
await page.mouse.click(120, 80, { button: "right" });
await page.mouse.down();
await page.mouse.up();
await page.mouse.wheel(0, 300);
```

Coordinates are CSS pixels from the top left of the page.
