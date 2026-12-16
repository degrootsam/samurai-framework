---
title: "Fixtures and hooks"
description: "Fixtures, beforeEach and afterEach hooks, and browser options such as locale and colour scheme"
---

A fixture gives a test something it needs, such as the page or a signed-in user, and cleans it up afterwards. A hook runs code before or after tests.

## Fixtures

The test function receives one object:

| Fixture       | Type                    | What it is                                                                                                                                                                                          |
| ------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`        | `Page`                  | The tab the test drives. See [Find elements](/framework/write-tests/find/) and [Pages and navigation](/framework/write-tests/pages/)                                                                |
| `browser`     | `Browser`               | The browser process. Use it for extra [contexts and pages](/framework/write-tests/pages/#contexts)                                                                                                  |
| `browserName` | `"firefox" \| "chrome"` | The browser this run of the test is in. With several [`browsers`](/framework/run-tests/browsers/#choose-the-browsers) the test runs once in each                                                    |
| `workerIndex` | `number`                | The worker process running the test, from 0. It is 0 when the run has one worker or none; use it to give each worker its own account or data                                                        |
| `env`         | read-only object        | The chosen environment's `variables`. Reading a name that is not defined throws                                                                                                                     |
| `secrets`     | read-only object        | Secrets by `UPPER_SNAKE_CASE` name. Reading one that is not set throws. See [secrets](/framework/write-tests/environments/#secrets)                                                                 |
| `inputs`      | read-only object        | The test's declared [inputs](/framework/write-tests/organise/#inputs-and-outputs): the value the run supplies, else the default. Reading a name the test did not declare throws                     |
| `outputs`     | `{ save }`              | Saves the text values the test declared as [outputs](/framework/write-tests/organise/#inputs-and-outputs)                                                                                           |
| `context`     | `BrowserContext`        | The browser context of `page` (cookies, storage); the same object as `page.context()`                                                                                                               |
| `baseURL`     | `string \| undefined`   | The run's `baseURL` (the environment's, else the project's); `undefined` when none is set                                                                                                           |
| `request`     | `APIRequestContext`     | Makes HTTP requests without the browser, with its own cookies: `await request.get("/api/users")`. See [API requests](/framework/write-tests/api/); `page.request` shares the page's cookies instead |
| `testInfo`    | `TestInfo`              | About the running test, see [Test info](/framework/write-tests/organise/#test-info)                                                                                                                 |
| `isMobile`    | `boolean`               | Whether the page runs as a phone (`use.isMobile`, [Chrome only](#use-options)); always `false` on Firefox                                                                                           |
| `hasTouch`    | `boolean`               | Whether the page has touch input (`use.hasTouch`, [Chrome only](#use-options)); always `false` on Firefox                                                                                           |

Tests may run at the same time, each in its own worker process and browser (see [Parallel runs](/framework/run-tests/parallel/#parallel-runs)). Do not let two tests depend on the same account or data; give each its own, or pick one by `workerIndex`.

```ts
// The field is labelled differently in the two browsers' date pickers
test("books a date", async ({ page, browserName }) => {
  await page.goto("/booking");
  const label = browserName === "chrome" ? "Date" : "Date (yyyy-mm-dd)";
  await page.getByLabel(label).fill("2026-10-19");
});
```

A step that belongs in one browser only goes in an `if` on `browserName`. Written this way, the app's step editor and the AI agent read it as a step with "Only in" set, and the report lists it as skipped in the other browsers:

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

```ts
test("uses test data", async ({ page, env, secrets }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(String(env.testUser));
  await page.getByLabel("Password").fill(secrets.TEST_PASSWORD!);
});
```

## Your own fixtures

`test.extend` returns a `test` that also has the fixtures you define. A fixture is a value, or a function that sets something up, hands it to the test with `use`, and cleans up after `use` returns:

```ts
import { test as base, expect } from "@revektory/samurai-framework";

const test = base.extend<{ shop: ShopPage; admin: { token: string } }>({
  shop: async ({ page, baseURL }, use) => {
    await page.goto(`${baseURL}/shop`);
    await use(new ShopPage(page)); // the test runs here
    // anything after use() runs once the test and its afterEach hooks are done
  },
  admin: async ({ secrets }, use) => {
    const token = await login(secrets.ADMIN_PASSWORD!);
    await use({ token });
    await logout(token);
  },
});

test("adds to the cart", async ({ shop }) => {
  await shop.add("Sword");
  await expect(shop.cart).toHaveText("1");
});
```

- **Lazy.** A fixture is set up only when a test or hook destructures it. `admin` above is not set up for a test that asks for `shop` alone. The destructuring is read from the function's source, so write it in the parameter list (`async ({ shop }) => ...`); a function that takes the fixtures whole (`async (f) => ...`) gets only the built-in ones, and `({ ...all })` sets every custom fixture up.
- **Dependencies.** A fixture destructures the built-in fixtures (`page`, `context`, `baseURL`, `testInfo`, `isMobile`, ...) and other custom ones in its own first parameter, and takes `{}` when it needs none. They are set up first and torn down last. A fixture that depends on an unknown one, or on itself through others, throws `extend(): ...` when `extend` is called.
- **One instance per test.** The `beforeEach` and `afterEach` hooks and the body of a test get the same instance. Fixtures are torn down in reverse order after the `afterEach` hooks, also when the test failed or timed out. A setup error fails the test as `fixture "shop" setup failed: ...`; a teardown error fails a passing test as `fixture "shop" teardown failed: ...`.
- **Auto fixtures.** `[async ({ page }, use) => {...}, { auto: true }]` is set up for every test, before the `beforeEach` hooks, whether or not anything asks for it.
- **Values.** A fixture that is not a function is handed over as it is (`answer: 42`). To use a function or an array as the value, set it up with `use`: an array of two with an options object second is read as `[fixture, options]`.
- **Overriding.** A fixture with the name of a built-in one replaces it for the tests of that `test` (`baseURL: "http://localhost:3000"`); inside, asking for the same name gets the one it replaces, so `page: async ({ page }, use) => ...` wraps the built-in page. This works the same when you extend an extended `test`.
- **Chaining.** `base.extend(...)` can be extended again. The result has the whole API (`describe`, `beforeEach`, `skip`, `use`, `info`, ...), and its tests are registered like any other, so `samurai list`, groups and the recorder find them. Hooks written on an extended `test` get its custom fixtures.
- **Scope.** A fixture lives as long as one test (`{ scope: "test" }`, the default) or as long as one worker (`{ scope: "worker" }`, see [Worker scope](#worker-scope)).

The types follow: give `extend` the fixtures' types as its generic, and the destructured names are typed in the body and the hooks. Put the extended `test` in a module of its own and import it in the specs.

### Describing a fixture for the catalog

The options object of `[fixture, options]` takes, next to `auto` and `scope`, what an editor or the command line needs to show the fixture without running anything:

| Key           | Meaning                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `label`       | The name to show (the fixture's name by default)                                                                   |
| `icon`        | A design-system icon name                                                                                          |
| `description` | One sentence                                                                                                       |
| `outputs`     | `{ name, label?, secret? }[]`: the keys of the value. A `secret` output reaches the test but never the report      |
| `timeout`     | Milliseconds a setup or a teardown may take. Default: the test timeout (a setup is also bound by the test timeout) |

`outputs` are the keys of a value that is a flat record of strings, numbers and booleans. A declared output that is not one of those fails the setup.

List the extended tests in the config and the catalog can be read without running a test:

```ts
// samurai.config.ts
import { test as shop } from "./fixtures/shop";

export default defineConfig({ fixtures: [shop] });
```

`listFixtures({ projectDir })` (from `@revektory/samurai-framework/runner`) returns, for each fixture, its `name`, `label`, `icon`, `description`, `scope`, `auto`, the fixtures it destructures (`dependencies`), its option fixture (below), its non-secret `outputs` and the names of its secret ones (`secretOutputs`, never their values). The run is refused before any test starts when two listed tests define a fixture of the same name (the message names both places), when a name does not match `/^[a-z][A-Za-z0-9]*$/`, or when the list holds something that is not an extended `test`. A fixture named like a built-in one (`page`, `baseURL`, ...) is listed with `overridesBuiltIn: true`.

### Use a fixture's outputs in steps

Destructure the fixture in the test and read its outputs where a step takes a value: a URL, a text to type, a text to check.

```ts
test(
  "opens the order",
  { use: { fixtures: { order: true } } },
  async ({ page, order }) => {
    await page.goto(`/orders/${order.id}`);
    await page.getByLabel("Order").fill(order.id);
    await expect(page.getByRole("heading")).toHaveText(order.id);
  },
);
```

The step editor reads `order.id` (also `order.address.city`) as a reference to the output, as it reads `env.NAME` and stored values, and keeps it when it writes the step; a step that reads an output adds the fixture to the test's parameters when it is missing. Only a fixture destructured under its own name counts (`{ order }`, not `{ order: o }`), never a built-in one (`page`, `request`, ...). The recorder writes a value you type, a URL you go to or a text you check as the output when it equals an output's value (see [Recording](/framework/reference/embedding/#recording)). A secret output can be read the same way (`order.token`); the recorder never writes one, since it never sees its value.

### Option fixtures

The settings of a fixture are an option fixture: a value fixture named `<name>Options`, marked `option: true`, that `use` can override. Its optional `fields` describe the form an editor shows, with the field types of flows (`text`, `code`, `expression`, `number`, `select`, `segmented`, `switch`), paths relative to the option object, and two more: `secret` holds the **name** of a secret and `variable` the name of a variable. The fixture receives the resolved value, never the name.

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

The pairing is checked when `extend` is called, and every message starts with `extend():`. It refuses an `orderOptions` without an `order`, `fields` on a fixture that is not an option fixture, `option: true` on a name that does not end in `Options`, and an option fixture that is not a plain object value, naming both fixtures.

Set the options with `use`, under the name of the option fixture: `test.use({ orderOptions: { items: 2 } })`, in config `use`, an environment's `use` or a group's `use`. The layers merge key by key (config, then environment, then group, then `test.use()`; the later one wins), over the defaults of the option fixture.

### Attaching fixtures with `use.fixtures`

A fixture a test does not destructure is not set up. The reserved `use` key `fixtures` sets one up anyway, by name, like an `auto` fixture (before the `beforeEach` hooks, in the order it was attached):

```ts
groups: [
  {
    name: "checkout",
    use: { fixtures: { customer: true, order: true }, orderOptions: { items: 2 } },
  },
],
```

`fixtures: { order: false }` removes the attachment in a later layer. The key works in config `use`, `environments[name].use`, a group's `use` and `test.use()`. A name that is not a fixture of the project (in `config.fixtures` or a [fixture file](#fixtures-made-in-the-app)), or in `test.use()` not defined by that `test`'s own `extend` either, is an error that lists the known ones.

The project's fixtures reach every test, also one written with the plain `test` (a recorded test, for example): an attachment sets them up, and the test can destructure them by name. Where the test's own `extend` defines a fixture of the same name, its own definition wins.

**An environment can turn a fixture off.** `environments: { production: { use: { fixtures: { order: false } } } }` makes every test that needs the fixture (by destructuring it, as a dependency, or because a layer attaches it) skipped, with the reason `Fixture order is turned off in production`. That `false` always wins: a group or `test.use()` cannot switch the fixture back on for that environment. Nothing broke; the test just cannot run there.

### Fixtures made in the app

The app makes fixtures without code, one JSON file each in the project's fixtures folder: `fixtures/<name>.fixture.json` (`fixturesDir` in the config chooses another folder). They are plain data, so they diff and review well, and they join the fixtures of `config.fixtures`: attach them with `use.fixtures`, or destructure them by name. A name that a file and `config.fixtures` both define stops the run before any test.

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

- `kind` says what the fixture does. This version runs `network` and `auth`; `api-seed` (data made through the API and removed afterwards) is planned, and a file with it stops the run with a message that says so.
- `name` matches `/^[a-z][A-Za-z0-9]*$/`, and the file is named after it. `label`, `icon` and `description` are for the catalog, as for a [code fixture](#describing-a-fixture-for-the-catalog).
- `options` are the kind's settings. `environments` changes them per environment, key by key: above, `dev` mocks nothing.
- `off` lists the environments the fixture is turned off in, as an environment's `use.fixtures: { name: false }` does: a test that needs it is skipped there.

A broken file stops the run before any test, with a message that starts with the file's name.

**`network`** mocks the page's requests with [`page.route`](/framework/write-tests/network/), from before the first navigation until the test ends. `options.rules` are tried in order; each has a `url` pattern and an `action`:

| `action`  | Does                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------- |
| `fulfill` | Answers without the server: `status` (default 200), `headers`, and `json` or `bodyFile` (a file next to the fixture file) |
| `abort`   | Fails the request, as a network error                                                                                     |
| `delay`   | Holds the request for `delayMs` milliseconds (default 1000), then sends it on                                             |

Or, instead of `rules`, `options.har` replays a HAR file (the file a browser's developer tools save with Network › Save all as HAR), relative to the fixture file's folder like `bodyFile`:

```json
{
  "kind": "network",
  "name": "shopFromFile",
  "options": { "har": "har/shop.har", "notFound": "abort" }
}
```

Every request of the page is looked up in the file by its method and URL (the order of the query parameters does not matter). A request the file has gets the file's status, headers and body; one the file has more than once gets each answer in turn, then the last one again. A request the file does not have is failed as a network error (`notFound: "abort"`, the default) or sent on (`"continue"`). Requests the browser never got an answer for are left out of the file's answers. A fixture has `rules` or `har`, not both: to add rules on top of a HAR file, make a second `network` fixture. A HAR file that is missing or is not a HAR file fails the setup of the tests that use the fixture (`options.har: har/shop.har isn't in the project`).

**`auth`** starts the test logged in. It runs a login test of your project once, keeps the session it leaves (cookies and local storage) and gives that to every test that uses the fixture, until the session is too old or stops working.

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

- `test` names the login test (a fixture without one fails the tests that use it at setup, not the whole run): its spec file, relative to the test folder, and its title. It runs in a browser context of its own, with the built-in fixtures (`page`, `env`, `secrets`, `inputs`, …) and without its hooks, and it must be written with the plain `test`. Its `inputs.username` and `inputs.password` are the fixture's `username` and `password`, so declare them: `test("Log in", { inputs: { username: "", password: "" } }, async ({ page, inputs }) => { … })`.
- `username` and `password` point at an environment variable (`{ "variable": NAME }`) or a [secret](/framework/write-tests/environments/#secrets) (`{ "secret": NAME }`), usually per environment. They are read when the fixture sets up; a secret's value is never written to the file or the session.
- `check` says how to tell that a session works: `{ "url": "/account" }` must open without being sent elsewhere, or `{ "locator": "#logout" }` must show on the base URL. The locator is a css or xpath selector, or locator code without `page.` in front: `{ "locator": "getByRole(\"button\", { name: \"Log out\" })" }`. Without a check, a saved session young enough is used as it is.
- `reuseSession` (default `true`) keeps the session in `.samurai/sessions/<environment>/<name>.json`, which only its owner can read; the folder ignores itself in git. `maxAgeMinutes` (default 60) is how old a saved session may be. An old session, or one that fails the check, logs in again and is saved anew. With `reuseSession: false` every test logs in.
- Before the test starts, the session goes into its browser context the way [`use.storageState`](/framework/write-tests/pages/#settings-use-and-pageuse) does. The test gets `{ username }`: `async ({ page, customer }) => customer.username`.
- A login that does not pass the check fails the test: `fixture "customer" setup failed: fixture "customer": the login test "Log in" ran, but the check failed: /account sent the browser to /login`.
- `method: "api"` (logging in with a request instead of a test) is not supported yet.

### Check a fixture

`samurai fixtures check <name> -e <environment>` sets one fixture up and tears it down again, in a browser of its own, without a test: it shows whether the fixture works in that environment, the outputs it gives and what it did (the requests it made, the pages it opened). A `network` fixture opens the base URL after its setup and counts the requests its rules fulfilled, aborted and delayed, or, replaying a HAR file, the requests answered from the file and the ones not in it (`GET /api/cart → from file 200`, `GET https://js.example.com/v3 → not in file, blocked`). A worker-scoped fixture is set up and torn down the same way. The setup and teardown run for real, so check against an environment where that is fine. See [`samurai fixtures`](/framework/reference/cli/#samurai-fixtures); from code it is `checkFixture` ([Embedding](/framework/reference/embedding/#fixtures-from-code)).

### Worker scope

`{ scope: "worker" }` sets a fixture up once per worker instead of once per test, for expensive setup that tests only read: a seeded account, a started service.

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

- It is **shared by the tests of one worker** that use it with the same resolved options and in the same environment. Different options (`test.use({ accountOptions: { plan: "pro" } })`) get an instance of their own.
- It is set up **lazily**, by the first test that needs it, and torn down **when the worker exits** (in-process runs: when the last test is done), last set up first and within the fixture's `timeout`. A failing teardown is logged; it cannot fail a test that is already reported.
- A failed setup fails the test that triggered it and is not kept: the next test tries again.
- A test-scoped fixture may depend on a worker-scoped one. A worker-scoped one may use `browserName`, `workerIndex`, `env`, `secrets`, `baseURL`, other worker fixtures, option fixtures and plain values, but not `page`, `context`, `request`, `browser`, `testInfo`, `inputs`, `outputs` or a test-scoped fixture: `extend()` throws `extend(): worker fixture "x" cannot use "page"`.
- With `workers: n` each worker has its own instance, so there can be up to `n`. A test file with `describe.serial` stays on one worker.

### Fixtures in the report

Every test result that set up at least one custom fixture (hand-written ones included) has a `fixtures` list in `report.json` and in the `test-end` event. It is absent for a test that used none.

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

`setup.status` is `passed`, `failed` (with an `error`) or `skipped` (a worker fixture another test of the worker had already set up). `teardown` is `passed` or `failed`, and is absent for a worker fixture, which is torn down after the test's result is written. `outputs` has the declared outputs that are not `secret`; a secret output never reaches the report. Fixtures that are plain values (no setup function, option fixtures included) are not listed. A fixture does not have a `log` function yet, so there is no `logs` list.

## Hooks

`beforeEach`, `afterEach`, `beforeAll` and `afterAll` come from the package, like `test`. They are also reachable as `test.beforeEach`, `test.afterEach`, `test.beforeAll` and `test.afterAll`, and `describe` as `test.describe` (with `.skip`, `.fixme`, `.only`, `.serial`, `.parallel` and `.configure`); both spellings are the same functions:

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
    /* once per worker, no page: seed data over HTTP, say */
  });
  beforeEach(async ({ page }) => {
    await page.goto("/cart");
  });
  afterEach(async ({ page }) => {
    /* runs after every test of the block */
  });
  afterAll(async ({ env }) => {
    /* when the worker is done */
  });

  test("pays", async ({ page }) => {
    /* the page is already on /cart */
  });
});
```

- **Scope.** A hook belongs to the `describe` it is written in, or to the file when it is at the top level. It applies to every test below it, in nested blocks too.
- **Order.** `beforeEach` runs outermost block first, `afterEach` innermost first, and the hooks of one block in the order they are written.
- **What they get.** `beforeEach` and `afterEach` get the test's [fixtures](#fixtures), `page` included, in the test's browser. `beforeAll` and `afterAll` get only `env`, `secrets`, `browserName` and `workerIndex`: no page, as they run once for many tests.
- **Time.** `beforeEach` and `afterEach` run inside the test's time limit. `beforeAll` and `afterAll` each have their own, the config's `timeout`.

When a hook fails:

- A failing `beforeEach` fails the test with `beforeEach hook failed: <message>`. The body does not run, and the `afterEach` hooks still do.
- `afterEach` runs after a passing, failing or skipped body. It does **not** run after a timeout, an abort or a closed browser: the time or the page is gone. A failing `afterEach` fails a passing test; when the body failed too, the body's error is the one reported.
- A failing `beforeAll` fails every test of its scope that the worker runs, each with `beforeAll hook failed: <message>`. The hook is not tried again on that worker, and its `afterAll` still runs.
- `test.skip(condition, reason)` inside a `beforeEach` skips the test.
- An `afterAll` error is written to `logs/combined.log`. It is not attached to a test, as those have ended.

`beforeAll` and `afterAll` run once per worker, scope and browser, so with N workers a `beforeAll` can run up to N times (once in a run with one worker). `afterAll` runs when the worker is done, which is the end of the run, not right after its `describe`. See [Parallel runs](/framework/run-tests/parallel/#parallel-runs).

## Use options

`test.use({...})` sets how the browser behaves for the `describe` block it is written in, or for the whole file when it is at the top level (before or after the tests, it makes no difference). The same options can be set for every test in the config's `use` (see [Configuration](/framework/reference/configuration/#use-options)). An inner block wins over an outer one, and both win over the config, key by key; an option that is left out keeps the value from further out.

```ts
import { test } from "@revektory/samurai-framework";

test.use({
  locale: "nl-NL",
  timezone: "Europe/Amsterdam",
  colorScheme: "dark",
});

test.describe("as a customer", () => {
  test.use({
    storageState: "auth/customer.json",
    extraHTTPHeaders: { "x-feature": "new-checkout" },
  });

  test("sees the order history", async ({ page }) => {
    await page.goto("/orders");
  });
});
```

| Option                | Value                                                                                                             | What it does                                                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `locale`              | BCP 47 tag, `"nl-NL"`                                                                                             | `navigator.language`, `Intl` formatting and the `Accept-Language` header                                                                                                |
| `timezone`            | IANA name, `"Asia/Tokyo"`                                                                                         | The timezone of `Date` and `Intl`                                                                                                                                       |
| `userAgent`           | string                                                                                                            | The `User-Agent` header and `navigator.userAgent`                                                                                                                       |
| `geolocation`         | `{ latitude, longitude, accuracy? }`                                                                              | The position `navigator.geolocation` reports; it answers once the permission is granted (`permissions: ["geolocation"]`, or `page.grantPermission("geolocation")`)      |
| `permissions`         | a list of `"geolocation"`, `"notifications"`, `"camera"`, `"microphone"`, `"clipboard-read"`, `"clipboard-write"` | Granted to every site the test's pages open, before the page's own script runs (below)                                                                                  |
| `offline`             | `boolean`                                                                                                         | `true`: no network, `navigator.onLine` is false and requests fail                                                                                                       |
| `orientation`         | `"portrait" \| "landscape"` or a full type such as `"landscape-secondary"`                                        | What `screen.orientation` reports                                                                                                                                       |
| `screen`              | `{ width, height }`                                                                                               | What `screen.width` and `screen.height` report                                                                                                                          |
| `javaScriptEnabled`   | `boolean`                                                                                                         | `false` runs pages without JavaScript                                                                                                                                   |
| `acceptInsecureCerts` | `boolean`                                                                                                         | Open sites with a self-signed, expired or mismatched certificate                                                                                                        |
| `hasTouch`            | `boolean`                                                                                                         | Touch input: `navigator.maxTouchPoints` is 1. **Chrome only**                                                                                                           |
| `isMobile`            | `boolean`                                                                                                         | A phone-like page: the layout viewport follows the page's `<meta name="viewport">`. **Chrome only**                                                                     |
| `storageState`        | path or `{ cookies, origins }`                                                                                    | Cookies and local storage to start with, in the format Playwright's `storageState` files use. A path is relative to the project folder; it is read when the test starts |
| `extraHTTPHeaders`    | `Record<string, string>`                                                                                          | Headers added to every request of the page. An inner value replaces the whole outer object, headers are not merged                                                      |
| `colorScheme`         | `"light" \| "dark" \| "no-preference"`                                                                            | What `prefers-color-scheme` reports. On Firefox `"no-preference"` means the browser's own setting                                                                       |

A `storageState` object looks like this (`expires` is in seconds; `-1` or no value is a session cookie):

```ts
test.use({
  storageState: {
    cookies: [
      {
        name: "session",
        value: "abc",
        domain: "example.com",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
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

Local storage can only be written once the browser is on its origin, so the framework opens a scratch tab on each origin of the state (the request is answered by the framework and never reaches the network), writes the entries and closes the tab before the test starts.

### Browser permissions

`permissions` grants browser permissions, so a page that asks for one gets it instead of a prompt nobody answers. Without it, both browsers start every permission of the list below at "prompt", so a test that depends on a permission says so:

```ts
test.use({
  permissions: ["geolocation"],
  geolocation: { latitude: 52.37, longitude: 4.9 },
});
```

Each listed permission is granted to the base URL's site when the test starts, and to every other site a page of the test opens as soon as the navigation to it starts, before the page's own script runs, in every context of the test. A permission that is not listed stays at "prompt": nobody answers it, so Firefox leaves the page waiting and headless Chrome turns it down. Chrome is started with these permissions at "prompt" rather than chromedriver's default, which allows geolocation and hands the page the computer's real position. The list of a later layer replaces the one before it (a test's list replaces the config's), it is not merged. A grant ends with the browser, so the next test starts at "prompt" again.

Give `geolocation` a location as well. Without one the browsers have no position to give: Firefox answers with an error at once, and Chrome never answers.

| Permission                          | Firefox                    | Chrome |
| ----------------------------------- | -------------------------- | ------ |
| `geolocation`, `notifications`      | yes                        | yes    |
| `camera`, `microphone`              | yes                        | yes    |
| `clipboard-read`, `clipboard-write` | no: skipped with a warning | yes    |

### A test's own use options

`test.use()` applies to the whole file or `describe` block. For one test only, give `use` in the test's options; it comes after the `test.use()` calls around the test, so it wins, and the other tests keep theirs. It takes the options of `test.use()` and is checked the same way:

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

The options apply to the test's `page`, to every page opened in its `context`, and to the contexts the test creates with `browser.newContext()`; options passed to `newContext` win. A wrong value is refused with `use(): what is wrong`, for example `use(): invalid locale "xx!"`, `use(): isMobile must be true or false, got "yes"` or `use(): storageState file "auth.json" could not be read: ...`. `test.use` itself refuses an option it does not know.

The options marked run time in [Settings](/framework/write-tests/pages/#settings-use-and-pageuse) (`locale`, `timezone`, `userAgent`, `geolocation`, `offline`, `orientation`, `screen`, `hasTouch`, `javaScriptEnabled`) can also be changed while a test runs, with `page.use({...})` and `context.use({...})`: the same names, applied now. `test.use()` is the declarative form (the value holds before the test starts), `page.use()` the run-time form. In `test.use()` and config `use`, `null` cancels a value from further out.

A renamed option is refused with the name to use: `use(): unknown option "timezoneId"; use "timezone"`.

A test without `use` options, in a project without them in the config, runs exactly as before.

### What each browser can do

`isMobile` and `hasTouch` work on Chrome only. On Firefox they are ignored with a warning that is printed once per process (any other option the browser does not support is skipped the same way; `page.use()` throws instead), and the `isMobile` and `hasTouch` fixtures are `false`: check them if a test depends on a phone layout, or skip it with `test.skip(({ browserName }) => browserName === "firefox")`. Every other option works on both browsers. The table of how each is done is in [Browsers](/framework/run-tests/browsers/#use-options-per-browser).
