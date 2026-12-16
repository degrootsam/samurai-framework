---
title: "Pages and navigation"
description: "Navigation, waiting, viewport, screenshots, PDF, dialogs, downloads, file uploads and extra tabs"
---

Everything here is on `page` (the fixture), `browser` or a browser context. `page.close()` closes the tab; calls on a page that was closed throw `page closed`.

## Navigation

```ts
await page.goto("/products"); // relative: needs a baseURL
await page.navigateTo("example.com"); // no scheme: https:// is added
await page.navigateTo("localhost:3000", {
  protocol: "http",
  wait: "interactive",
});
await page.reload();
await page.goBack(); // false when there is no history entry
await page.goForward();
console.log(await page.url(), await page.title());
```

- `goto(url, options?)` resolves URLs starting with `/`, `./` or `../` against the base URL (`page.setBaseURL(...)`, else the environment's `baseURL`). Other URLs go to `navigateTo`.
- `navigateTo(url, options?)` options:
  - `wait`: `"none"` (return at once), `"interactive"` (DOMContentLoaded) or `"complete"` (load, the default; config `navigation.waitUntil`)
  - `timeout`: ms the navigation may take (default 30 000; config `navigation.timeout`)
  - `protocol`: scheme added to a URL without one (default `"https"`)
- A failed or slow navigation throws `NavigationError`. `reload()` takes the same `wait` and `timeout`; Firefox doesn't support `ignoreCache` and throws `UnsupportedOperationError` if you ask for it.

## Going to a page

```ts
await page.goto("/products"); // resolved against the environment's baseURL
await page.goto("https://example.com", { wait: "interactive" });
```

A URL starting with `/`, `./` or `../` needs a `baseURL` (config, environment, or `page.setBaseURL(...)`); without one `goto` throws. Anything else is navigated to as is (`navigateTo` adds `https://` to a URL without a scheme). See [Navigation](#navigation).

## Waiting

```ts
await page.waitForLoadState(); // "load" (default), "domcontentloaded" or "networkidle"
await page.waitForNetworkIdle({ idleTime: 500, timeout: 10_000 });
```

`waitForNetworkIdle` waits until no request has been in flight for `idleTime` ms (default 500; config `network.idleTime`). Long-lived requests (server-sent events, long polling) keep the page busy until the timeout. It throws if config `network.track` is `false`. Call `waitForLoadState` after the action that starts a navigation; a document that is still the old one counts.

```ts
await page.waitForTimeout(2000); // wait 2 s
```

`waitForTimeout(ms)` waits a fixed time and throws a `RangeError` for a negative or non-finite value. Prefer waiting for something (an assertion, `waitForNetworkIdle`) when you can.

For element state use [`locator.waitFor`](/framework/write-tests/act/#waiting-for-state); for traffic see [Network](/framework/write-tests/network/).

### Waiting for the URL

```ts
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL("**/dashboard"); // a glob
await page.waitForURL(/\/orders\/\d+$/); // a RegExp, tested on the full URL
await page.waitForURL((url) => url.searchParams.get("tab") === "billing"); // a function of a URL object
await page.waitForURL("/checkout", {
  waitUntil: "domcontentloaded",
  timeout: 10_000,
});
```

`waitForURL(url, { timeout?, waitUntil? })` polls the page's URL, so it also sees a `history.pushState`, and returns at once when the URL already matches. A string equals the URL, or is a glob when it has `*` (`*` stops at `/`, `**` does not); a string starting with `/`, `./` or `../` resolves against the base URL as in `goto`. When it matches, the page waits for `waitUntil` (`"load"` by default, `"domcontentloaded"` or `"networkidle"`, as in `waitForLoadState`). `timeout` (default config `navigation.timeout`, 30 000 ms) applies to the URL and then again to the load state. A miss throws `UrlTimeoutError`, which names the pattern and the last URL. To _check_ a URL rather than wait for it, use [`expect(page).toHaveURL`](/framework/write-tests/check/#the-page-expectpage).

## Viewport

Every page starts at 1280×720 (config `use.viewport`; `null` keeps the browser's own size), so layout and screenshots match across machines.

```ts
await page.setViewport({ width: 390, height: 844, devicePixelRatio: 3 });
await page.setViewportSize({ width: 390, height: 844 }); // Playwright's name for the same call
await page.setViewport(null); // browser's own size
console.log(page.viewportSize()); // { width: 390, height: 844 }, or null
```

`viewportSize()` is synchronous: the page remembers the last size it applied, whether through `setViewport`, `setViewportSize` or the default it gets when the browser opens it. It is `null` before a size is known, after `setViewport(null)` (the browser's own size is not read back) and when config `use.viewport` is `null`. It returns a copy and does not read the page, so a size changed by the page itself or by `screen` is not reflected.

## Screenshots and PDF

```ts
await page.screenshot({ path: "out/home.png", fullPage: true });
await page.screenshot({
  type: "jpeg",
  quality: 80,
  clip: { x: 0, y: 0, width: 400, height: 300 },
});
await page.getByTestId("chart").screenshot({ path: "out/chart.png" }); // one element
await page.screenshot({ name: "after-sign-in", fullPage: true }); // saved with the run
const pdf = await page.pdf({
  path: "out/page.pdf",
  format: "A4",
  printBackground: true,
});
```

Both return a `Buffer` and also write to `path` (folders are created). `quality` (0–100) only applies to JPEG. PDF options: `landscape`, `scale` (0.1–2), `pageRanges`, `margin` (cm), `printBackground`, `format`.

`name` saves the image in the result folder next to the report, and lists it in the test's report entry (see [Reports](/framework/run-tests/reports/#screenshots)). It combines with `path`. The name keeps letters, digits, `-` and `_`; every other character becomes `-`, and an empty name becomes `screenshot`. In one test, a repeated name gets `-2`, `-3`, …. The recorder's Screenshot tool writes this step.

## Dialogs

`alert`, `confirm`, `prompt` and `beforeunload` prompts are handled for you so a test can't hang: a dialog nobody answers is dismissed (`beforeunload` is accepted). To answer one yourself, listen before the action:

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
const file = await download.path(); // waits until the download finished; returns its location

const chooser = await page.waitForFileChooser({
  trigger: () => page.getByText("Upload").click(),
});
await chooser.setFiles("./fixtures/avatar.png");

// Playwright style: same waits under one name, with an optional predicate
const same = await page.waitForEvent("filechooser", {
  trigger: () => page.getByText("Upload").click(),
});
```

`waitForEvent` accepts `download`, `filechooser`, `request` and `response`.

Downloads are saved under `downloadsDir` (default `result/downloads`), in a folder per browser that is removed again when nothing was downloaded. A failed download makes `path()` throw `DownloadError`; `download.failure()` returns the reason or `null`. File pickers never show on screen; answer them with `setFiles`, which takes paths (relative ones resolve against the project folder) or `generatedFile(…)`. For a visible `<input type=file>`, `locator.setInputFiles` is simpler.

## Running code in the page

```ts
const title = await page.evaluate("document.title"); // an expression
const count = await page.evaluate(
  (min) => document.querySelectorAll("li").length > min,
  3,
); // a function and one argument
const data = await page.evaluate(async () => (await fetch("/api/me")).json()); // a promise is awaited
```

`evaluate(fn, arg?)` takes a function, the source of a function (`"(a) => a.x"`, `"async () => 1"`, `"function () {...}"`) or any other string, which is an expression (it takes no argument). A function is called with `arg` as its only argument. The page's own error comes through as a `ScriptError` whose message holds the page's (`Script threw: Error: boom`). For code on an element see [Running code on the element](/framework/write-tests/act/#running-code-on-the-element).

The result types are exported from `@revektory/samurai-framework/browser`, so you can use `instanceof` and type the results: `ScriptError`, `ScriptSerializationError`, `ElementHandle` (what a DOM node comes back as; it has a `sharedId`), `RemoteObject` (a value that cannot be copied, such as a function, kept by its `type`), `UrlTimeoutError` (thrown by `waitForURL`), and the types `PageFunction` and `BoundingBox` (what `boundingBox()` returns).

A string counts as a function when it starts with `function`, `async function`, or an arrow function head (`x =>`, `(a, b) =>`, `async () =>`). Anything else, such as `"(() => 1)()"`, is an expression.

What comes back:

| In the page                                                                                                                                      | In your test                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| string, number, boolean, `null`, `undefined`, `NaN`, `Infinity`, `-0`                                                                            | the same value                                                                              |
| array, plain object (also an instance of a class: its own properties), nested to any depth                                                       | an array or object; an `undefined` property is kept; a circular reference is rebuilt        |
| `Date`, `RegExp`, `Map`, `Set`, `BigInt`                                                                                                         | the same kind of value                                                                      |
| a DOM element                                                                                                                                    | an element reference (`ElementHandle`) you can pass as an argument to a later call          |
| a function, `window`, `Error`, `Symbol`, typed array, `ArrayBuffer`, `WeakMap`, `NodeList`, `Proxy`, generator, `URL` and other platform objects | a `RemoteObject` that only has the `type` the browser reported (`"function"`, `"error"`, …) |

Return what you need as plain data (`el.textContent`, `error.message`, `[...nodeList].map(...)`) rather than the object itself.

### Functions under tsx

`tsx` and esbuild add a `__name(...)` helper around named functions, and around an arrow function assigned to a variable. The helper does not exist in the page, so `evaluate` refuses such a function before sending it, with a `ScriptSerializationError` that says so:

```ts
await page.evaluate(() => {
  function double(n: number) {
    return n * 2;
  } // named inner function: refused under tsx
  return double(2);
});
```

Write the function without inner named functions (pass callbacks inline: `list.map((n) => n * 2)`), or pass it as a string, which is sent as written:

```ts
await page.evaluate(
  "() => { function double(n) { return n * 2; } return double(2); }",
);
```

## Page content

```ts
await page.setContent(
  "<button>Go</button><style>button { color: red }</style><script>document.title = 'x'</script>",
);
const html = await page.content(); // "<!DOCTYPE html><html>…"
await page.setContent(html2, { waitUntil: "domcontentloaded", timeout: 5000 });
```

`setContent(html, { waitUntil?, timeout? })` replaces the document in place (`document.open()`, `write()`, `close()`), so scripts and styles in `html` run and apply, and then waits for `waitUntil` (`"load"` by default). The page keeps its URL and origin; it is not a `data:` page, whose opaque origin Firefox restricts. Timing out throws `LoadStateTimeoutError`. `content()` returns the document as it is now, doctype included.

## Init scripts

Run code in the page before any page script, in every future document and once in the current one:

```ts
await page.addInitScript(() => {
  window.__testMode = true;
});
await page.addInitScript(
  (flags) => {
    window.flags = flags;
  },
  { beta: true },
);
```

The argument must be JSON-serialisable. The function is serialised as source, so it can't use variables from the test file.

## Console output and page errors

Logging starts when the page opens, so early output is kept.

```ts
page.on("console", (message) => console.log(message.type(), message.text())); // also page.once and page.off
page.on("pageerror", (error) => console.error(error.message));
page.getLogs(); // newest entries, oldest first (buffer of 1000)
page.pageErrors(); // uncaught exceptions
page.clearLogs();
page.allowPageErrors(); // this test may have page errors even if logs.failOnPageError is on
```

The runner puts the log in the [report](/framework/run-tests/reports/#page-logs) according to config `logs`.

## Settings: use and page.use()

One vocabulary sets how the browser behaves: the `use` options. In the config, in a group and in `test.use()` they are fixed before the test starts ([Use options](/framework/write-tests/fixtures/#use-options)). While a test runs, `page.use()` and `context.use()` take the same names and apply them now. Same options, different timing.

```ts
await page.use({ locale: "nl-NL", timezone: "Europe/Amsterdam" });
await page.use({ offline: true });
await page.grantPermission("geolocation");
await page.use({ geolocation: { latitude: 52.37, longitude: 4.9 } });
```

`undefined` leaves an option alone, `null` restores the real value. `page.use()` changes that page; `context.use()` changes every page of the context, including pages opened later; a page's own `use()` wins over its context's. `browser.newContext()` takes the same options.

Run-time options: `locale`, `timezone`, `userAgent`, `geolocation`, `offline`, `orientation`, `screen`, `hasTouch`, `javaScriptEnabled`. The others (`acceptInsecureCerts`, `isMobile`, `storageState`, `extraHTTPHeaders`, `colorScheme`) are fixed when the browser or context starts and are refused by `page.use()` with `use(): colorScheme can only be set before the browser starts: ...`. A renamed option is refused with the new name (`use(): unknown option "timezoneId"; use "timezone"`). Values are checked before anything is sent, with the same messages as config `use`.

An option the browser does not support is handled by where it was set:

| Where                                                 | Browser lacks the option                                                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| config `use`, a group's `use`, `test.use()`           | Skipped with a warning, printed once per process (`isMobile` and `hasTouch` on Firefox); the rest is applied         |
| `page.use()`, `context.use()`, `browser.newContext()` | Throws `UseUnsupportedError` naming the option and what was applied before it; `newContext` leaves no context behind |

Firefox 158 does not support `hasTouch` and `javaScriptEnabled` at run time (`javaScriptEnabled` is a profile setting there: put it in config `use`, a group's `use` or `test.use()`); Chrome 155 supports every run-time option. If a later option fails, the earlier ones stay applied and `UseError` lists which. Geolocation only answers once the permission is granted: list it in `use.permissions` (see [Browser permissions](/framework/write-tests/fixtures/#browser-permissions)) or call `page.grantPermission("geolocation")`.

## Contexts

A context is an isolated session inside one browser: its own cookies, storage and cache. Use them for two users at once or for a clean slate within a test.

```ts
test("two users", async ({ browser }) => {
  const alice = await browser.newContext({ locale: "nl-NL" });
  const bob = await browser.newContext({ acceptInsecureCerts: true });
  const alicePage = await alice.newPage();
  const bobPage = await bob.newPage();
  // …
});
```

`browser.close()` removes contexts that are still open. `newContext` accepts the run-time `use` options (see [Settings](#settings-use-and-pageuse)) plus `acceptInsecureCerts` and `unhandledPromptBehavior`.

On a context:

```ts
await context.addCookies([
  { name: "session", value: "abc", url: "https://example.com", httpOnly: true },
]);
const cookies = await context.cookies({ name: "session" });
await context.clearCookies();
const session = await context.storageState(); // cookies and local storage, for use.storageState
await context.use({ timezone: "Asia/Tokyo" }); // every page, including later ones
await context.setPermission("geolocation", "granted", "https://example.com");
context.pages();
await context.close(); // the default context can't be closed
```

`context.storageState()` gives the context's cookies and the local storage of the origins its open pages are on, in the shape `use.storageState` takes: save it to a file after logging in, and start later tests from it.

`browser.contexts()` lists the default context and the open ones. `page.context()` gives a page's context.
