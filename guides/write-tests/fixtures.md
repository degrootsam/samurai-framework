---
title: "Fixtures and hooks"
description: "Fixtures, beforeEach and afterEach hooks, and browser options such as locale and colour scheme"
---

A fixture gives a test something it needs, such as the page or a signed-in user, and cleans it up afterwards. A hook runs code before or after tests.

## Fixtures

The test function receives these:

| Fixture       | What it is                                                                            |
| ------------- | ------------------------------------------------------------------------------------- |
| `page`        | The tab the test drives                                                               |
| `context`     | The page's browser context: cookies, storage                                          |
| `browser`     | The browser, for extra [contexts and pages](/framework/write-tests/pages/#contexts)   |
| `browserName` | `"firefox"` or `"chrome"`                                                             |
| `workerIndex` | The worker running the test, from 0. Use it to give each worker its own account       |
| `env`         | The environment's [variables](/framework/write-tests/environments/)                   |
| `secrets`     | The environment's [secrets](/framework/write-tests/environments/#secrets)             |
| `inputs`      | The test's [inputs](/framework/write-tests/organise/#inputs-and-outputs)              |
| `outputs`     | Saves the test's [outputs](/framework/write-tests/organise/#inputs-and-outputs)       |
| `baseURL`     | The run's base URL, or `undefined`                                                    |
| `request`     | HTTP requests with their own cookies. See [API requests](/framework/write-tests/api/) |
| `testInfo`    | About the running test. See [Test info](/framework/write-tests/organise/#test-info)   |
| `isMobile`    | Whether the page runs as a phone. Chrome only                                         |
| `hasTouch`    | Whether the page has touch input. Chrome only                                         |

Tests can run at the same time. Don't let two tests share an account or data: give each its own, or pick one by `workerIndex`.

```ts
test("uses test data", async ({ page, env, secrets }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(String(env.testUser));
  await page.getByLabel("Password").fill(secrets.TEST_PASSWORD!);
});
```

A step for one browser only goes in an `if` on `browserName`. The app and the report then show it as "only in Chrome":

```ts
test("finds a store", async ({ page, browserName }) => {
  await page.getByRole("button", { name: "Use my location" }).click();
  if (browserName === "chrome") {
    await expect(
      page.getByRole("dialog", { name: "Allow location" }),
    ).toBeVisible();
  }
});
```

## Your own fixtures

`test.extend` adds your own fixtures. A fixture sets something up, hands it to the test with `use`, and cleans up after:

```ts
import { test as base, expect } from "@revektory/samurai-framework";

const test = base.extend<{ shop: ShopPage; admin: { token: string } }>({
  shop: async ({ page, baseURL }, use) => {
    await page.goto(`${baseURL}/shop`);
    await use(new ShopPage(page)); // the test runs here
  },
  admin: async ({ secrets }, use) => {
    const token = await login(secrets.ADMIN_PASSWORD!);
    await use({ token });
    await logout(token); // cleanup
  },
});

test("adds to the cart", async ({ shop }) => {
  await shop.add("Sword");
  await expect(shop.cart).toHaveText("1");
});
```

- **Lazy.** A fixture is set up only for tests that ask for it by name: `async ({ shop }) => ...`.
- **Dependencies.** A fixture can ask for other fixtures, built-in or your own.
- **One per test.** Hooks and the test share the same instance. Cleanup runs after `afterEach`, also when the test failed.
- **Auto.** `[fn, { auto: true }]` sets it up for every test.
- **Values.** A fixture can be a plain value: `answer: 42`.
- **Override.** Name a fixture like a built-in one to replace it. Ask for the same name inside to wrap it: `page: async ({ page }, use) => ...`.
- **Chain.** An extended `test` can be extended again.
- **Scope.** Per test (default), or per worker: see [Worker scope](#worker-scope).

Put the extended `test` in its own module and import it in your specs.

### Describing a fixture for the catalog

Describe a fixture so the app and the command line can show it:

| Key           | Meaning                                                                             |
| ------------- | ----------------------------------------------------------------------------------- |
| `label`       | The name to show                                                                    |
| `icon`        | A design-system icon name                                                           |
| `description` | One sentence                                                                        |
| `outputs`     | `{ name, label?, secret? }[]`: what it gives. Secret outputs never reach the report |
| `timeout`     | Milliseconds for setup or cleanup. Default: the test timeout                        |

Then list the extended tests in the config:

```ts
// samurai.config.ts
import { test as shop } from "./fixtures/shop";

export default defineConfig({ fixtures: [shop] });
```

Fixture names start with a lower-case letter and use letters and digits. Two fixtures with the same name stop the run.

### Use a fixture's outputs in steps

Read a fixture's outputs wherever a step takes a value:

```ts
test(
  "opens the order",
  { use: { fixtures: { order: true } } },
  async ({ page, order }) => {
    await page.goto(`/orders/${order.id}`);
    await expect(page.getByRole("heading")).toHaveText(order.id);
  },
);
```

- The step editor keeps `order.id` as a reference.
- When you record, a value that equals an output is written as the output.

### Option fixtures

Give a fixture settings with a `<name>Options` fixture marked `option: true`. Its `fields` describe the form the app shows:

```ts
export const test = base.extend<{
  orderOptions: { items: number; paid: boolean };
  order: { id: string; total: number };
}>({
  orderOptions: [
    { items: 1, paid: true }, // the defaults
    {
      option: true,
      fields: [
        { path: "items", type: "number", label: "Items", default: 1 },
        { path: "paid", type: "switch", label: "Paid", default: true },
      ],
    },
  ],
  order: [
    async ({ request, orderOptions }, use) => {
      const res = await request.post("/orders", { data: orderOptions });
      const order = await res.json();
      await use({ id: order.id, total: order.total });
      await request.delete(`/orders/${order.id}`);
    },
    {
      label: "Seeded order",
      icon: "package",
      description: "Creates a paid order and deletes it afterwards.",
      outputs: [
        { name: "id", label: "Order id" },
        { name: "total", label: "Total" },
      ],
    },
  ],
});
```

- Field types: `text`, `code`, `expression`, `number`, `select`, `segmented`, `switch`, `secret` (a secret's name) and `variable` (a variable's name).
- Set options with `use`: `test.use({ orderOptions: { items: 2 } })`, or in the config, an environment or a group. Later layers win, key by key.

### Attaching fixtures with `use.fixtures`

Set up a fixture for tests that don't ask for it by name:

```ts
groups: [
  {
    name: "checkout",
    use: { fixtures: { customer: true, order: true }, orderOptions: { items: 2 } },
  },
],
```

- Works in the config's `use`, an environment, a group and `test.use()`.
- `{ order: false }` removes it again in a later layer.
- Project fixtures reach every test, recorded ones too.

**Turn a fixture off per environment.** `environments: { production: { use: { fixtures: { order: false } } } }` skips every test that needs `order` in production. Nothing can switch it back on there.

### Fixtures made in the app

The app saves fixtures as JSON files in `fixtures/` (`fixturesDir` in the config). They work like code fixtures: attach them or ask for them by name.

```json
{
  "kind": "network",
  "name": "paymentsDown",
  "label": "Payment provider down",
  "options": {
    "rules": [
      {
        "url": "**/api/pay",
        "action": "fulfill",
        "status": 503,
        "json": { "error": "down" }
      },
      { "url": "**/ads/**", "action": "abort" }
    ]
  },
  "environments": { "dev": { "rules": [] } },
  "off": ["production"]
}
```

| Key                            | Meaning                                        |
| ------------------------------ | ---------------------------------------------- |
| `kind`                         | `network` or `auth`                            |
| `name`                         | The fixture's name; the file is named after it |
| `label`, `icon`, `description` | For the catalog                                |
| `options`                      | The kind's settings                            |
| `environments`                 | Settings that differ per environment           |
| `off`                          | Environments where the fixture is off          |

**`network`** mocks the page's requests. Rules are tried in order:

| `action`  | Does                                                          |
| --------- | ------------------------------------------------------------- |
| `fulfill` | Answers itself: `status`, `headers`, and `json` or `bodyFile` |
| `abort`   | Fails the request                                             |
| `delay`   | Holds it for `delayMs` (default 1000), then sends it on       |

Or replay a HAR file saved from your browser's developer tools:

```json
{
  "kind": "network",
  "name": "shopFromFile",
  "options": { "har": "har/shop.har", "notFound": "abort" }
}
```

- Requests are matched by method and URL.
- A request not in the file fails (`"abort"`, default) or goes through (`"continue"`).
- Use `rules` or `har`, not both.

**`auth`** starts the test logged in. It runs your login test once, keeps the session and reuses it until it gets old or stops working.

```json
{
  "kind": "auth",
  "name": "customer",
  "label": "Logged-in customer",
  "options": {
    "test": { "file": "auth/login.spec.ts", "title": "Log in" },
    "check": { "url": "/account" },
    "maxAgeMinutes": 60
  },
  "environments": {
    "staging": {
      "username": { "variable": "customerEmail" },
      "password": { "secret": "CUSTOMER_PW" }
    }
  }
}
```

- **`test`**: the login test, written with the plain `test`. It gets the username and password as inputs, so declare them: `test("Log in", { inputs: { username: "", password: "" } }, async ({ page, inputs }) => { … })`.
- **`username`, `password`**: a variable (`{ "variable": NAME }`) or a [secret](/framework/write-tests/environments/#secrets) (`{ "secret": NAME }`).
- **`check`**: how to tell the session works.
  - `{ "url": "/account" }` must open without a redirect, or
  - `{ "locator": "#logout" }` must show on the base URL. A CSS or XPath selector, or locator code without `page.`: `{ "locator": "getByRole(\"button\", { name: \"Log out\" })" }`.
  - You can also pick the check while you record the login test.
- **`reuseSession`** (default `true`) and **`maxAgeMinutes`** (default 60): how long a session is reused. Sessions are kept in `.samurai/sessions/`, private and ignored by git.
- The test gets `{ username }`: `async ({ page, customer }) => customer.username`.
- Logging in with an API request (`method: "api"`) isn't supported yet.

### Check a fixture

Try one fixture on its own, without a test:

```sh
npx samurai fixtures check customer -e staging
```

You see whether it works, its outputs and what it did (requests, pages). Setup and cleanup run for real, so pick a safe environment. See [`samurai fixtures`](/framework/reference/cli/#samurai-fixtures).

### Worker scope

`{ scope: "worker" }` sets a fixture up once per worker, for expensive setup that tests only read:

```ts
const test = base.extend<{ account: { id: string } }>({
  account: [
    async ({ request }, use) => {
      const created = await createAccount();
      await use({ id: created.id });
      await deleteAccount(created.id);
    },
    { scope: "worker" },
  ],
});
```

- Shared by the tests of one worker with the same options.
- Set up by the first test that needs it, cleaned up when the worker ends.
- It can't use `page`, `context`, `request`, `browser`, `testInfo`, `inputs`, `outputs` or test-scoped fixtures.

### Fixtures in the report

Each test lists the fixtures it set up in `report.json`:

```jsonc
"fixtures": [
  {
    "name": "order",
    "scope": "test",
    "setup": { "status": "passed", "durationMs": 41 },
    "teardown": { "status": "passed", "durationMs": 12 },
    "outputs": { "id": "o-17", "total": 20 }
  }
]
```

Secret outputs are left out.

## Hooks

```ts
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  test,
} from "@revektory/samurai-framework";

describe("checkout", () => {
  beforeAll(async ({ env }) => {
    /* once per worker, no page */
  });
  beforeEach(async ({ page }) => {
    await page.goto("/cart");
  });
  afterEach(async ({ page }) => {
    /* after every test of the block */
  });
  afterAll(async ({ env }) => {
    /* when the worker is done */
  });

  test("pays", async ({ page }) => {
    /* the page is already on /cart */
  });
});
```

They are also on `test`: `test.beforeEach`, and so on.

| Hook                      | Runs                                | Gets                                           |
| ------------------------- | ----------------------------------- | ---------------------------------------------- |
| `beforeEach`, `afterEach` | Around each test, in its time limit | The test's fixtures, `page` too                |
| `beforeAll`, `afterAll`   | Once per worker                     | `env`, `secrets`, `browserName`, `workerIndex` |

- A hook applies to its `describe` block, or the whole file at the top level.
- `beforeEach` runs outer blocks first; `afterEach` inner blocks first.
- A failing `beforeEach` fails the test; `afterEach` still runs.
- `afterEach` doesn't run after a timeout.
- A failing `beforeAll` fails every test it covers.
- With several workers, `beforeAll` runs once per worker. See [Parallel runs](/framework/run-tests/parallel/#parallel-runs).

## Use options

`test.use({...})` sets how the browser behaves, for a `describe` block or the whole file. Set them for every test in the config's [`use`](/framework/reference/configuration/#use-options). Inner wins over outer, key by key.

```ts
test.use({
  locale: "nl-NL",
  timezone: "Europe/Amsterdam",
  colorScheme: "dark",
});

test.describe("as a customer", () => {
  test.use({ storageState: "auth/customer.json" });

  test("sees the order history", async ({ page }) => {
    await page.goto("/orders");
  });
});
```

| Option                | Value                                  | Does                                             |
| --------------------- | -------------------------------------- | ------------------------------------------------ |
| `locale`              | `"nl-NL"`                              | Language, `Intl` formats, `Accept-Language`      |
| `timezone`            | `"Asia/Tokyo"`                         | Time zone of `Date` and `Intl`                   |
| `userAgent`           | string                                 | The user agent                                   |
| `geolocation`         | `{ latitude, longitude, accuracy? }`   | The position. Needs the `geolocation` permission |
| `permissions`         | `["geolocation", ...]`                 | See [Browser permissions](#browser-permissions)  |
| `offline`             | `boolean`                              | No network                                       |
| `orientation`         | `"portrait"`, `"landscape"`            | Screen orientation                               |
| `screen`              | `{ width, height }`                    | Screen size                                      |
| `javaScriptEnabled`   | `boolean`                              | `false`: no JavaScript                           |
| `acceptInsecureCerts` | `boolean`                              | Allow bad certificates                           |
| `hasTouch`            | `boolean`                              | Touch input. Chrome only                         |
| `isMobile`            | `boolean`                              | Phone layout. Chrome only                        |
| `storageState`        | path or `{ cookies, origins }`         | Cookies and local storage to start with          |
| `extraHTTPHeaders`    | `Record<string, string>`               | Headers on every request                         |
| `colorScheme`         | `"light"`, `"dark"`, `"no-preference"` | `prefers-color-scheme`                           |

A `storageState` file uses Playwright's format:

```ts
test.use({
  storageState: {
    cookies: [
      { name: "session", value: "abc", domain: "example.com", path: "/" },
    ],
    origins: [
      {
        origin: "https://example.com",
        localStorage: [{ name: "token", value: "t-1" }],
      },
    ],
  },
});
```

Change most options during a test with `page.use({...})`. A wrong or unknown option is an error that says what's wrong.

### Browser permissions

Without `permissions`, a page that asks for one gets no answer. Grant what the test needs:

```ts
test.use({
  permissions: ["geolocation"],
  geolocation: { latitude: 52.37, longitude: 4.9 },
});
```

- Granted to every site the test opens.
- Always give `geolocation` a location too.
- A test's list replaces the config's.

| Permission                          | Firefox | Chrome |
| ----------------------------------- | ------- | ------ |
| `geolocation`, `notifications`      | yes     | yes    |
| `camera`, `microphone`              | yes     | yes    |
| `clipboard-read`, `clipboard-write` | no      | yes    |

### A test's own use options

For one test only, give `use` in its options:

```ts
test(
  "shows the nearest shop",
  {
    use: {
      permissions: ["geolocation"],
      geolocation: { latitude: 52.37, longitude: 4.9 },
    },
  },
  async ({ page }) => {
    await page.goto("/shops");
  },
);
```

It wins over `test.use()` around it.

### What each browser can do

`isMobile` and `hasTouch` work on Chrome only. Firefox ignores them with a warning. Skip a phone-only test there with `test.skip(({ browserName }) => browserName === "firefox")`. See [Browsers](/framework/run-tests/browsers/#use-options-per-browser).
