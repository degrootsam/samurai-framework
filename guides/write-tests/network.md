---
title: "Network"
description: "Wait for requests and responses, and mock, block or change network traffic"
---

Wait for requests and responses, read them, and mock, block or change them.

## Waiting for traffic

Start the wait **before** the action that causes it, or pass `trigger`, which runs once the wait is set up so nothing can be missed:

```ts
const response = await page.waitForResponse("**/api/users", {
  trigger: () => page.getByRole("button", { name: "Load" }).click(),
  timeout: 10_000,
});
expect(response.status).toBe(200);
const users = await response.json<{ id: number }[]>();

const request = await page.waitForRequest(
  (r) => r.method === "POST" && r.url.endsWith("/orders"),
);
```

What to match:

| Pattern          | Matches                                   |
| ---------------- | ----------------------------------------- |
| `"https://a/b"`  | Exactly that URL                          |
| `"**/api/*"`     | `*` is anything but `/`; `**` is anything |
| `/\.png$/`       | A `RegExp` on the URL                     |
| `(r) => boolean` | Your own check                            |

### Events

```ts
page.on("request", (r) => console.log(r.method, r.url));
page.on("response", (r) => console.log(r.status, r.url));
page.on("requestfailed", (r) => console.log(r.url, r.errorText));
```

- A request has `url`, `method`, `headers`, `resourceType` (`document`, `script`, `image`, …) and more.
- A response has `url`, `status`, `statusText`, `headers`, `fromCache` and its `request`.

### Response bodies

```ts
const body = await response.body(); // Buffer
const text = await response.text();
const data = await response.json();
```

- Bodies are there for responses you waited for or listened to.
- For any other response, set `network.collectBodies: true` in the config. It uses more memory.
- Bodies over 10 MiB (`network.maxBodySize`) aren't kept.

## Mocking, blocking and modifying

`page.route(pattern, handler)` holds matching requests until the handler answers. **Await the answer.**

```ts
// Mock an API
await page.route("**/api/users", (route) =>
  route.fulfill({ json: [{ id: 1, name: "Sam" }] }),
);

// Custom status, headers and body
await page.route("**/api/fail", (route) =>
  route.fulfill({ status: 503, headers: { "retry-after": "5" }, body: "busy" }),
);

// Block images
await page.route(/\.(png|jpg|gif)$/, (route) => route.abort());

// Change a request and let it through
await page.route("**/api/**", (route) =>
  route.continue({ headers: { ...route.request().headers, "x-test": "1" } }),
);

// Decide per request
await page.route("**/*", async (route) => {
  if (route.request().resourceType === "image") return route.abort();
  return route.fallback(); // pass to the next matching route, or let it continue
});
```

| Answer              | Does                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `fulfill(options)`  | Answers without the network: `status`, `headers`, `contentType`, and `body` or `json`                                     |
| `continue(options)` | Sends it on, optionally with another `url`, `method`, `headers` or `postData`. Firefox changes `url` for navigations only |
| `abort()`           | Fails the request                                                                                                         |
| `fallback()`        | Hands it to the next matching route; with none left, it continues                                                         |

- Routes added later are asked first.
- A handler that doesn't answer in 30 s lets the request through.
- An error in a handler fails the test.
- `page.unroute(pattern)` and `page.unrouteAll()` remove routes.

## Cache

```ts
await page.setCacheDisabled(true); // every request goes to the server
```
