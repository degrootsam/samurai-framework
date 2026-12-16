---
title: "API requests"
description: "HTTP requests from a test, sharing cookies with the page"
---

Send HTTP requests from a test without the browser: log in through the API, set up test data, check a backend.

There are three ways to get a request context:

| Where                                | Cookies                                                  |
| ------------------------------------ | -------------------------------------------------------- |
| `page.request` and `context.request` | Shared with the page, both ways                          |
| the `request` fixture                | Its own, for one test. Starts from `use.storageState`    |
| `await request.newContext(options)`  | Its own. Import `request`; close it with `api.dispose()` |

```ts
import { test, expect } from "@revektory/samurai-framework";

test("log in through the API, then use the page", async ({ page }) => {
  const login = await page.request.post("/api/login", {
    data: { user: "ada", password: "secret" },
  });
  expect(login.ok()).toBe(true);
  // The login cookie is in the browser too: the page is logged in
  await page.goto("/account");
});
```

## Methods

`get`, `post`, `put`, `patch`, `delete` and `head` take a URL and options. `fetch(url, { method })` takes any method.

A relative URL resolves against the context's `baseURL`, else the run's.

| Option              | Does                                                                   |
| ------------------- | ---------------------------------------------------------------------- |
| `headers`           | Extra headers for this call                                            |
| `params`            | Query parameters: an object, `URLSearchParams` or a string             |
| `data`              | The body. An object is sent as JSON; a string or `Buffer` as it is     |
| `form`              | Sent as `application/x-www-form-urlencoded`                            |
| `multipart`         | Fields and files: `{ title: "x", avatar: { name, mimeType, buffer } }` |
| `timeout`           | Milliseconds, default 30000. `0` is no limit                           |
| `failOnStatusCode`  | Throw for a status outside 200 to 299                                  |
| `ignoreHTTPSErrors` | Accept any certificate                                                 |
| `maxRedirects`      | Default 20. `0` returns the redirect itself                            |
| `maxRetries`        | Retry when the connection drops before an answer. Default 0            |

Use only one of `data`, `form` and `multipart`.

## The response

| Method                       | Returns                                     |
| ---------------------------- | ------------------------------------------- |
| `status()`, `statusText()`   | `404`, `"Not Found"`                        |
| `ok()`                       | `true` for 200 to 299                       |
| `url()`                      | The final URL, after redirects              |
| `headers()`                  | An object with lower-case names             |
| `headersArray()`             | `[{ name, value }]`, as they arrived        |
| `body()`, `text()`, `json()` | The body as a `Buffer`, text or parsed JSON |
| `dispose()`                  | Frees the body                              |

## Cookies

- `page.request` and `context.request` send the browser's cookies and keep the ones the server sets. The page sees them on its next load.
- A standalone context has its own cookies. Save them for another context with `storageState()`:

```ts
const api = await request.newContext({ baseURL: "https://shop.example" });
await api.post("/api/login", { form: { user: "ada", password: "secret" } });
const state = await api.storageState();
await api.dispose();
// later: test.use({ storageState: state })
```

## Options of a context

`request.newContext({ ... })`:

| Option              | Does                                                 |
| ------------------- | ---------------------------------------------------- |
| `baseURL`           | Where relative URLs go. Default: the run's `baseURL` |
| `extraHTTPHeaders`  | Sent with every request                              |
| `ignoreHTTPSErrors` | Accept any certificate                               |
| `storageState`      | A path or object to start the cookies from           |

The built-in contexts follow the run's [`use` options](/framework/write-tests/fixtures/#use-options).

## Errors and secrets

Errors name the method and the URL, such as `fetch(): ECONNREFUSED (GET http://localhost:3000/api)`. They never include credentials, the query string or headers like `Authorization`.

## Limits

- No HTTP proxy.
- Requests don't appear in the page's [network events](/framework/write-tests/network/) or the report.
- `storageState()` has cookies only.
