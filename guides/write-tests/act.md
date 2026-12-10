---
title: "Act on elements"
description: "Click, type, press keys, select, check, hover and drag, with auto-waiting; read what an element shows"
---

Click, type, choose and drag on the elements you [found](/framework/write-tests/find/), or read what they show.

## Actions

Actions wait until the element is **actionable** before they act, then fail with a message that says which check was failing.

| Action                                      | Waits for                                                          | Does                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `click(options?)`                           | attached, visible, stable (not moving), enabled, not covered       | Scrolls into view, clicks the centre (or `position`) with real pointer input; `button`, `clickCount`, `modifiers`, `delay` shape the click, see below                                                    |
| `fill(value, options?)`                     | attached, visible, enabled, editable, not covered                  | Clicks the field, selects its content and types `value`; `""` clears it                                                                                                                                  |
| `check(options?)`                           | attached, visible, stable, enabled, not covered                    | Checks a checkbox, radio or switch. Does nothing when it is already checked. A hidden input behind a `<label>` is checked by clicking the label                                                          |
| `uncheck(options?)`                         | the same as `check`                                                | Unchecks a checkbox or switch; does nothing when it is already unchecked                                                                                                                                 |
| `setChecked(checked, options?)`             | the same as `check`                                                | `check()` or `uncheck()`, whichever brings the element to `checked`                                                                                                                                      |
| `selectOption(values, options?)`            | attached, visible, enabled                                         | Selects options of a `<select>`; see below                                                                                                                                                               |
| `focus(options?)`                           | attached                                                           | Focuses the element                                                                                                                                                                                      |
| `press(key, options?)`                      | attached, visible, enabled                                         | Focuses the element and presses a key or a chord (`Control+a`) with real keyboard input; see [Keys](#keys-and-chords)                                                                                    |
| `dblclick(options?)`                        | the same as `click`                                                | `click` with two presses: `mousedown`, `mouseup`, `click` twice, then `dblclick`                                                                                                                         |
| `hover(options?)`                           | attached, visible, stable, not covered (enabled is not needed)     | Moves the mouse onto the element: `:hover`, `mouseover`, `mouseenter`, menus and tooltips that show on hover                                                                                             |
| `tap(options?)`                             | the same as `click`                                                | Touches the element with a touch pointer: `pointerdown` with `pointerType: "touch"`, `touchstart`, `touchend`, then the mouse events a tap ends in                                                       |
| `dragTo(target, options?)`                  | source like `click`, target attached, visible, stable, not covered | Presses on the element, moves to `target` in steps and releases there; see [Drag and drop](#drag-and-drop)                                                                                               |
| `dispatchEvent(type, eventInit?, options?)` | attached                                                           | Fires a synthetic event at the element, even a hidden one; see below                                                                                                                                     |
| `blur(options?)`                            | attached                                                           | Removes focus from the element                                                                                                                                                                           |
| `clear(options?)`                           | the same as `fill`                                                 | Empties an input, textarea or editable element, as `fill("")` does                                                                                                                                       |
| `pressSequentially(text, options?)`         | attached, visible, enabled                                         | Focuses the element and types `text` one key press at a time, `delay` ms apart; unlike `fill` it does not select or replace what is there                                                                |
| `setInputFiles(files, options?)`            | attached, enabled (need not be visible)                            | Sets the files of an `<input type=file>`; `[]` clears them. Paths are relative to the project folder; `generatedFile(…)` entries are allowed                                                             |
| `dropFiles(files, options?)`                | attached, visible                                                  | Drops files on the element with synthetic `dragenter`, `dragover` and `drop` events (`isTrusted` is false, so a page that only accepts trusted drops rejects them). Same file entries as `setInputFiles` |
| `screenshot(options?)`                      | attached, visible                                                  | Screenshot of just this element                                                                                                                                                                          |

Options for `click`, `dblclick`, `hover`, `tap`, `dragTo`, `fill`, `clear`, `focus`, `blur`, `press`, `pressSequentially`, `dispatchEvent`, `check`, `uncheck`, `setChecked` and `selectOption`:

```ts
await button.click({ timeout: 10_000 }); // ms to keep trying; default: expect.timeout (5000)
await button.click({ force: true }); // skip every check except "attached"
await button.click({ timeout: 0 }); // check once, don't wait
```

### Click, hover and tap options

`click`, `dblclick`, `hover` and `tap` also take:

```ts
await button.click({ position: { x: 10, y: 5 } }); // pixels from the element's top left corner (default: the centre); that point must be uncovered
await button.click({ button: "right" }); // "left" (default), "middle" or "right"
await button.click({ clickCount: 3 }); // presses in a row; 2 is a double click
await button.click({ delay: 200 }); // ms between press and release (a long press)
await row.click({ modifiers: ["Shift"] }); // "Alt", "Control", "ControlOrMeta" (Meta on macOS), "Meta", "Shift": held during the action
await menu.hover(); // reveals what shows on :hover
await item.tap(); // a touch pointer instead of the mouse
```

`button`, `clickCount` and `delay` are for `click` and `dblclick` (`dblclick` is `click` with `clickCount: 2`); `hover` and `tap` take `position`, `modifiers`, `timeout` and `force`. A bad option throws before the page is touched: `click(): unknown button "back"`. On Chrome a tap is followed by the mouse events and a `contextmenu` with `detail` -1, as Chrome's own touch input does; Firefox sends `mousedown`, `mouseup` and `click` only.

### Keys and chords

`press(key)` takes a key, or a chord: modifiers joined to a key with `+`.

```ts
await field.press("Enter");
await field.press("Control+a"); // select all
await field.press("Shift+Tab");
await field.press("ControlOrMeta+Enter"); // Meta on macOS, Control elsewhere
await field.press("Control++"); // the plus key itself
await field.press("a", { delay: 100 }); // ms between key down and key up
```

Named keys: `Enter`, `Escape`, `Tab`, `Backspace`, `Delete`, `Space`, `Insert`, `Home`, `End`, `PageUp`, `PageDown`, `F1` to `F12`, the arrows, and the modifiers `Control`, `Shift`, `Alt` and `Meta`. `KeyA` and `Digit1` mean `a` and `1`. Anything else must be a single character. An unknown key throws `press(): unknown key "Hyper"`. For keys not tied to an element, use [`page.keyboard`](#keyboard-and-mouse).

### Drag and drop

```ts
await page.getByText("Card 1").dragTo(page.getByTestId("done-column"));
await handle.dragTo(page.locator("div[@id='area']"), {
  sourcePosition: { x: 5, y: 5 },
  targetPosition: { x: 300, y: 200 },
  steps: 20, // pointer moves between the two points (default 10)
});
```

`dragTo` waits for both ends (the source like a click, the target to be visible, stable and uncovered), presses on the source, moves to the target in steps and releases, with real pointer input. That is enough for drags a page builds from `mousedown` / `mousemove` / `mouseup` or pointer events.

HTML5 drag and drop (`draggable="true"`, `dragstart`, `dragover`, `drop`) differs per browser:

- **Chrome** runs a real drag: `dragstart`, `drag`, `dragenter`, `dragover`, `drop` and `dragend` are trusted events.
- **Firefox** starts the drag (`dragstart`, `dragenter` and `dragover` are real) but never drops it from synthetic pointer input: no `drop`, no `dragend`. After the gesture `dragTo` fires them itself as synthetic events (`isTrusted` is false) on the target and the source, with a `DataTransfer` that holds what the page's `dragstart` handler stored. As in a real drag, `drop` only fires when the page cancelled `dragover`. A page that accepts only trusted drops does not see the drop on Firefox. When the browser started no drag at all but the source is `draggable="true"`, the whole sequence is fired synthetically.

### dispatchEvent

```ts
await page.getByTestId("card").dispatchEvent("dragstart"); // a DragEvent with a fresh DataTransfer
await field.dispatchEvent("keydown", { key: "k" }); // a KeyboardEvent
await widget.dispatchEvent("ping", { detail: 3 }); // any other type: a plain Event
```

The event class follows the type: mouse types (`click`, `mousedown`, ...) make a `MouseEvent`, `pointer*` a `PointerEvent`, `keydown` / `keyup` a `KeyboardEvent`, `focus` / `blur` a `FocusEvent`, `input` an `InputEvent`, `wheel`, drag, composition, touch, animation and transition types their own classes, anything else an `Event`. `eventInit` is plain data merged over `bubbles`, `cancelable` and `composed`, which are all true. The event is synthetic (`isTrusted` is false) and no visibility, enabled or hit checks apply; use `click` for what a user does.

`fill` types key by key, so the page's `input` and `keydown` handlers run. `setInputFiles` and `dropFiles` paths are relative to the project folder (absolute paths are used as they are) and must exist on the machine the browser runs on:

```ts
await page.getByLabel("Avatar").setInputFiles("files/avatar.png");
await page
  .locator("input[@type='file']")
  .setInputFiles(["files/a.png", "files/b.png"]); // needs `multiple`
await page.getByTestId("dropzone").dropFiles(["files/a.png", "files/b.png"]);
```

### generatedFile

`generatedFile({ name, size, type? })` stands in for a big file you don't want in the repository. The bytes are pseudo-random, the same in every run (seeded with the name and size), and written at run time to `result/files/`, then removed when the run ends. `size` is a number of bytes or a string with a unit (`B`, `KB`, `MB`, `GB`, powers of 1024, for example `"60 MB"`).

```ts
import { generatedFile } from "@revektory/samurai-framework";

await page
  .getByLabel("Upload")
  .setInputFiles(
    generatedFile({ name: "huge.pdf", size: "60 MB", type: "application/pdf" }),
  );
```

`type` reaches the page through `dropFiles` only. `setInputFiles` hands the browser a path, so the browser takes the type from the file name's extension.

## Checkboxes, radios and selects

```ts
await page.getByLabel("I accept the terms").check();
await page.getByRole("checkbox", { name: "News" }).setChecked(false);
await page.getByRole("switch", { name: "Dark mode" }).check({ trial: true }); // waits, doesn't click
```

`check`, `uncheck` and `setChecked` take `{ timeout, force, trial }`. They work on native checkboxes and radio buttons and on elements with `role=checkbox`, `radio`, `switch`, `menuitemcheckbox` or `menuitemradio`, which read `aria-checked`. An element already in the target state is left alone: nothing is clicked, and it only has to be attached. `trial: true` waits for the element to be actionable and stops there. The click is real pointer input, and the state is read again afterwards.

They throw when:

- the element is none of the above: `check(): element is not a checkbox, radio, or role=checkbox/radio/switch`;
- you uncheck a radio button: `uncheck(): a radio button cannot be unchecked`;
- the click did not change the state: `check(): clicking the checkbox did not change its state`.

`selectOption` takes a value or a list of them and returns the values that are selected afterwards:

```ts
await page.getByLabel("Country").selectOption("Netherlands"); // a value or a label
await page.locator("select").selectOption({ index: 1 });
const chosen = await page
  .getByLabel("Toppings")
  .selectOption(["cheese", { label: "Olives" }]); // the values now selected
```

A string matches an option's `value` or its label. An object `{ value, label, index }` must match every field you give (`index` is 0-based). In a `<select multiple>` the given options replace the current selection; in a single select the first match is chosen. It focuses the select and fires one `input` and one `change` event. It waits until the select is visible and enabled and every wanted option exists, and takes `{ timeout, force }`. If an option never appears it throws `selectOption(): no option matches "x" in <selector> within 5000ms`, and on anything but a `<select>`, `selectOption(): <selector> is not a <select>`.

## Reading

These don't wait; they read the element as it is now.

| Method                    | Returns                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `textContent()`           | Trimmed text, or `null` when the element is missing                                                                                               |
| `innerText()`             | The rendered text, as a person would copy it (untrimmed, hidden descendants left out), or `null` when the element is missing                      |
| `innerHTML()`             | The markup inside the element, or `null` when the element is missing                                                                              |
| `allTextContents()`       | The `textContent` of every match as the page has it (untrimmed); `[]` when nothing matches                                                        |
| `allInnerTexts()`         | The `innerText` of every match; `[]` when nothing matches                                                                                         |
| `boundingBox()`           | `{ x, y, width, height }` in CSS pixels from the viewport's top left, or `null` when the element is missing or not rendered (`display: none`)     |
| `inputValue()`            | Value of an input, textarea or select, or `null`                                                                                                  |
| `getAttribute(name)`      | Attribute value, or `null` when the element or the attribute is missing                                                                           |
| `isVisible()`             | Whether the element exists, has a box and isn't hidden by CSS                                                                                     |
| `isHidden()`              | The opposite of `isVisible()`: true for a hidden element and for one that is missing                                                              |
| `isEnabled()`             | Whether the element exists and isn't disabled                                                                                                     |
| `isDisabled()`            | The opposite of `isEnabled()`: true for a disabled element and for one that is missing                                                            |
| `accessibleName()`        | The accessible name (`""` when there is none), or `null` when the element is missing                                                              |
| `accessibleDescription()` | The accessible description (`aria-describedby`, else `aria-description`, else `title` when it isn't the name), `""` when there is none, or `null` |
| `isEditable()`            | Whether it exists and accepts typing                                                                                                              |
| `count()`                 | Number of matching elements                                                                                                                       |
| `getBoundingClientRect()` | The element's box; throws when it is missing                                                                                                      |

`textContent()` trims its text; Playwright's does not. That is kept so existing tests keep their results, and `allTextContents()` follows Playwright instead and returns the text untrimmed (trim it yourself when you compare). For a missing element the single-element reads answer `null`, where Playwright waits and then times out. `boundingBox()` does not scroll, so a box below the fold has a `y` larger than the viewport; an element with `visibility: hidden` still has a box. In a strict locator the single-element reads throw for several matches; `allTextContents()`, `allInnerTexts()` and `evaluateAll()` never do.

To _wait_ for a value, use an [assertion](/framework/write-tests/check/).

## Waiting for state

```ts
await spinner.waitFor({ state: "hidden", timeout: 10_000 });
```

States: `"visible"` (default), `"hidden"` (not attached counts), `"attached"`, `"detached"`. It does not scroll.

## Running code on the element

```ts
const id = await page.getByTestId("row").evaluate((el) => el.dataset.id);
const total = await page
  .locator("li")
  .evaluate((el, factor) => el.children.length * factor, 3);
const labels = await page
  .locator("li")
  .evaluateAll(
    (els, upper) =>
      els.map((el) => (upper ? el.textContent.toUpperCase() : el.textContent)),
    true,
  );
```

- `evaluate(fn, arg?, { timeout? })` waits until the element is attached (a hidden element is fine), then calls `fn(element, arg)` in the page and returns the result. A missing element ends in the usual `ActionTimeoutError` (`evaluate`, with the selector). A strict locator throws `evaluate(): strict mode violation` for several matches.
- `evaluateAll(fn, arg?)` calls `fn(elements, arg)` with an array of every match, in document order. It does not wait, gives `[]` when nothing matches and ignores strict mode.
- `fn` is a function or the source of one (`"(el) => el.id"`); `arg` is one value: plain objects, arrays, `Date`, `Map`, `Set`, `RegExp`, `BigInt`, `NaN`, `undefined`, and an element reference from an earlier call. Functions, symbols, circular structures and instances of your own classes are refused with a `TypeError` before anything is sent.
- A promise is awaited. If the page function throws, you get a `ScriptError` with the page's own message (`Script threw: Error: ...`), not "Failed to locate element".
- What comes back is described under [Running code in the page](/framework/write-tests/pages/#running-code-in-the-page). The page function runs in the page: it cannot see variables of your test.

Under `tsx` a function must not contain a named inner function; see the [note](/framework/write-tests/pages/#functions-under-tsx).

## Keyboard and mouse

`page.keyboard` and `page.mouse` send real input to whatever has focus or sits at a point, for what no single locator owns: shortcuts, drawing, a canvas.

```ts
await page.keyboard.press("Control+a"); // a key or a chord; same names as locator.press
await page.keyboard.press("Shift+Tab");
await page.keyboard.type("hello", { delay: 50 }); // one key press per character, ms apart; "\n" is Enter
await page.keyboard.down("Shift"); // held until up(); a held Shift capitalizes the next key
await page.keyboard.press("a"); // "A"
await page.keyboard.up("Shift");
await page.keyboard.insertText("pasted text"); // one step, fires input but no key events

await page.mouse.move(100, 200, { steps: 10 }); // straight line from the last mouse position
await page.mouse.click(120, 80, { button: "right", clickCount: 1, delay: 0 });
await page.mouse.dblclick(120, 80);
await page.mouse.down(); // press where the mouse is
await page.mouse.up();
await page.mouse.wheel(0, 300); // scroll the element under the mouse
```

Coordinates are CSS pixels from the top left of the visible page. `keyboard.down` and `up` take one key, not a chord; BiDi remembers which keys are down between calls. `mouse.move` interpolates from the last position set through `page.mouse` (it starts at 0, 0); a locator action moves the pointer without telling it. `insertText` writes at the caret of the focused input, textarea or editable element (also in a same-origin frame) and does nothing when none has focus.

Firefox quirks: a headless Firefox window has no system focus, so `focus` and `blur` events do not fire there (the focus itself moves; `document.activeElement` changes). And when the page under a pointer that has not moved is replaced, Firefox hit-tests the next `mouse.wheel` against the old page: move the mouse to a new point first. Errors read `keyboard.press(): unknown key "Hyper"` and `mouse.click(): unknown button "back"`.
