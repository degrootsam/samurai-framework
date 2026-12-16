---
title: "Pages and navigation"
description: "Navigation, waiting, viewport, screenshots, PDF, dialogs, downloads, file uploads and extra tabs"
---

Everything here is on `page` (the fixture), `browser` or a browser context.

## Navigation

```ts
await page.goto("/products"); // relative to baseURL
await page.goto("https://example.com", { wait: "interactive" });
await page.navigateTo("example.com"); // https:// is added
await page.reload();
await page.goBack(); // false when there's no history
await page.goForward();
console.log(await page.url(), await page.title());
```

| Option     | Meaning                                             |
| ---------- | --------------------------------------------------- |
| `wait`     | `"none"`, `"interactive"` or `"complete"` (default) |
| `timeout`  | Ms the navigation may take. Default 30 000          |
| `protocol` | Added to a URL without one. Default `"https"`       |

A relative URL needs a `baseURL`. A failed navigation throws `NavigationError`.

## Waiting

```ts
await page.waitForLoadState(); // "load" (default), "domcontentloaded" or "networkidle"
await page.waitForNetworkIdle({ idleTime: 500, timeout: 10_000 });
await page.waitForTimeout(2000); // a fixed wait; prefer waiting for something
```

- `waitForNetworkIdle` waits until no request has run for 500 ms. Streaming requests keep it busy.
- For an element, use [`locator.waitFor`](/framework/write-tests/act/#waiting-for-state). For traffic, see [Network](/framework/write-tests/network/).

### Waiting for the URL

```ts
await page.waitForURL("**/dashboard"); // a glob
await page.waitForURL(/\/orders\/\d+$/); // a RegExp
await page.waitForURL((url) => url.searchParams.get("tab") === "billing");
await page.waitForURL("/checkout", {
  waitUntil: "domcontentloaded",
  timeout: 10_000,
});
```

It also sees URL changes without a page load. To check a URL instead, use [`expect(page).toHaveURL`](/framework/write-tests/check/#the-page-expectpage).

## Viewport

Pages start at 1280×720 (config `use.viewport`).

```ts
await page.setViewport({ width: 390, height: 844, devicePixelRatio: 3 });
await page.setViewportSize({ width: 390, height: 844 }); // Playwright's name
await page.setViewport(null); // the browser's own size
page.viewportSize(); // { width: 390, height: 844 }
```

## Screenshots and PDF

```ts
await page.screenshot({ path: "out/home.png", fullPage: true });
await page.screenshot({
  type: "jpeg",
  quality: 80,
  clip: { x: 0, y: 0, width: 400, height: 300 },
});
await page.getByTestId("chart").screenshot({ path: "out/chart.png" });
await page.screenshot({ name: "after-sign-in" }); // kept with the run's report
const pdf = await page.pdf({
  path: "out/page.pdf",
  format: "A4",
  printBackground: true,
});
```

- Both return a `Buffer`, and write to `path` if given.
- `name` keeps the image with the report. See [Reports](/framework/run-tests/reports/#screenshots).
- PDF options: `landscape`, `scale`, `pageRanges`, `margin`, `printBackground`, `format`.

## Dialogs

Alerts, confirms and prompts nobody answers are dismissed, so a test can't hang. To answer one, listen before the action:

```ts
page.on("dialog", async (dialog) => {
  console.log(dialog.type(), dialog.message());
  await dialog.accept("my answer"); // or dialog.dismiss()
});
await page.getByRole("button", { name: "Delete" }).click();
```

## Downloads and file pickers

```ts
const download = await page.waitForDownload({ trigger: () => link.click() });
console.log(download.suggestedFilename());
const file = await download.path(); // waits for the download

const chooser = await page.waitForFileChooser({
  trigger: () => page.getByText("Upload").click(),
});
await chooser.setFiles("./fixtures/avatar.png");
```

- `page.waitForEvent("download" | "filechooser" | "request" | "response")` works too.
- Downloads go to `result/downloads` (`downloadsDir`).
- For a file input you can see, `locator.setInputFiles` is simpler.

## Running code in the page

```ts
const title = await page.evaluate("document.title");
const many = await page.evaluate(
  (min) => document.querySelectorAll("li").length > min,
  3,
);
const me = await page.evaluate(async () => (await fetch("/api/me")).json());
```

- Pass a function with one argument, or an expression as a string.
- An error in the page comes back as a `ScriptError`.
- Return plain data: text, numbers, arrays, objects, `Date`, `Map`, `Set`. A DOM element comes back as a reference you can pass to a later call.

For code on one element, see [Running code on the element](/framework/write-tests/act/#running-code-on-the-element).

### Functions under tsx

Under `tsx`, a function with a named inner function can't be sent to the page:

```ts
await page.evaluate(() => {
  function double(n: number) {
    return n * 2;
  } // refused under tsx
  return double(2);
});
```

Write it inline (`list.map((n) => n * 2)`), or pass the function as a string.

## Page content

```ts
await page.setContent("<button>Go</button>");
const html = await page.content();
```

`setContent` replaces the document; its scripts and styles run. The page keeps its URL.

## Init scripts

Run code before the page's own scripts, in every document:

```ts
await page.addInitScript(() => {
  window.__testMode = true;
});
await page.addInitScript((flags) => (window.flags = flags), { beta: true });
```

It can't use variables from your test file.

## Console output and page errors

```ts
page.on("console", (message) => console.log(message.type(), message.text()));
page.on("pageerror", (error) => console.error(error.message));
page.getLogs(); // the latest 1000 entries
page.pageErrors(); // uncaught exceptions
page.allowPageErrors(); // don't fail this test on page errors
```

The report keeps the log according to config `logs`. See [Page logs](/framework/run-tests/reports/#page-logs).

## Settings: use and page.use()

The [use options](/framework/write-tests/fixtures/#use-options) set before a test starts. `page.use()` and `context.use()` change them during a test:

```ts
await page.use({ locale: "nl-NL", timezone: "Europe/Amsterdam" });
await page.use({ offline: true });
await page.grantPermission("geolocation");
await page.use({ geolocation: { latitude: 52.37, longitude: 4.9 } });
```

- `null` restores the real value.
- `context.use()` changes every page of the context.
- Changeable during a test: `locale`, `timezone`, `userAgent`, `geolocation`, `offline`, `orientation`, `screen`, `hasTouch`, `javaScriptEnabled`. The rest only before.
- Firefox can't change `hasTouch` or `javaScriptEnabled` during a test: set them in `use`.

## Contexts

A context is a separate session in one browser, with its own cookies and storage. Use it for two users at once:

```ts
test("two users", async ({ browser }) => {
  const alice = await browser.newContext({ locale: "nl-NL" });
  const bob = await browser.newContext();
  const alicePage = await alice.newPage();
  const bobPage = await bob.newPage();
});
```

On a context:

```ts
await context.addCookies([
  { name: "session", value: "abc", url: "https://example.com" },
]);
const cookies = await context.cookies({ name: "session" });
await context.clearCookies();
const state = await context.storageState(); // save after logging in, reuse as use.storageState
await context.setPermission("geolocation", "granted", "https://example.com");
context.pages();
await context.close();
```
