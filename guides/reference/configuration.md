---
title: "Configuration"
description: "Every option of samurai.config.ts, with its default"
---

Settings live in `samurai.config.ts` in your project folder.

```ts title="samurai.config.ts"
import { defineConfig } from "@revektory/samurai-framework";

export default defineConfig({
  srcDir: "./tests",
  browsers: ["firefox"],
  timeout: 30000,
  environments: {
    local: { baseURL: "http://localhost:3000" },
  },
  defaultEnvironment: "local",
});
```

## Options

### Files

<!-- options -->

| Option         | Default              | Meaning                                                                 |
| -------------- | -------------------- | ----------------------------------------------------------------------- |
| `srcDir`       | `"./src"`            | Folder with your `*.spec.ts` files.                                     |
| `filesDir`     | `"files"`            | Folder for files the recorder uploads.                                  |
| `plansDir`     | `"plans"`            | Folder for [test plans](/framework/use-with-ai/agent/#planning-a-test). |
| `downloadsDir` | `"result/downloads"` | Where downloads are saved.                                              |

### Running tests

<!-- options -->

| Option           | Default                         | Meaning                                                                                                                            |
| ---------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `browsers`       | `["firefox"]`                   | `firefox`, `chrome` or both. See [Browsers](/framework/run-tests/browsers/).                                                       |
| `workers`        | half the CPUs                   | Tests at the same time: a number or `"50%"`. See [Workers](/framework/run-tests/parallel/#workers).                                |
| `retries`        | `0`                             | Times a failing test runs again. See [Retries](/framework/run-tests/parallel/#retries).                                            |
| `fullyParallel`  | not set                         | Whether the tests of one file may run on different workers. See [Fully parallel](/framework/run-tests/parallel/#fully-parallel).   |
| `forbidOnly`     | true when CI is set, else false | Stop a run that contains `test.only`. See [forbidOnly](/framework/run-tests/ci/#forbidonly).                                       |
| `domSnapshot`    | `"on-failure"`                  | `"off"`, `"on-failure"`, `"retain-on-failure"` or `"each-step"`. See [DOM snapshots](/framework/run-tests/reports/#dom-snapshots). |
| `timeout`        | `30000`                         | Time (ms) one test may take.                                                                                                       |
| `expect.timeout` | `5000`                          | Time (ms) actions and checks keep retrying.                                                                                        |
| `groups`         | none                            | Named sets of tests. See [Groups](#groups).                                                                                        |

### Environments and servers

<!-- options -->

| Option                         | Default | Meaning                                                                                                                      |
| ------------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `baseURL`                      | none    | What `page.goto("/…")` resolves against.                                                                                     |
| `environments`                 | none    | Named environments. See [Environments and secrets](/framework/write-tests/environments/).                                    |
| `defaultEnvironment`           | none    | Environment used when `--env` and `SAMURAI_ENV` are absent.                                                                  |
| `webServer`                    | none    | Servers to start for the run. See [Web server](#web-server).                                                                 |
| `globalSetup` `globalTeardown` | none    | A module (or function) that runs once before / after all tests. See [Global setup and teardown](#global-setup-and-teardown). |

### Browser

<!-- options -->

| Option                                                                                                                                                                                                                                                                   | Default                                | Meaning                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `browserPaths`                                                                                                                                                                                                                                                           | none                                   | Executables to launch instead of the downloaded builds. See [Browser paths](/framework/run-tests/browsers/#use-a-browser-of-your-own). |
| `use.viewport`                                                                                                                                                                                                                                                           | `{ width: 1280, height: 720 }`         | Viewport of every new page; `null` keeps the browser's own size.                                                                       |
| `use.headless`                                                                                                                                                                                                                                                           | headless when CI is set, else a window | Run the browser without a window.                                                                                                      |
| `use.strictSelectors`                                                                                                                                                                                                                                                    | `false`                                | Fail when a locator matches several elements. See [Strict mode](/framework/write-tests/find/#strict-mode).                             |
| `use.locale` `use.timezone` `use.userAgent` `use.geolocation` `use.offline` `use.orientation` `use.screen` `use.javaScriptEnabled` `use.acceptInsecureCerts` `use.hasTouch` `use.isMobile` `use.storageState` `use.extraHTTPHeaders` `use.colorScheme` `use.permissions` | none                                   | How every test's browser behaves; `test.use()` overrides them per file or `describe`. See [Use options](#use-options).                 |
| `bidi.commandTimeout`                                                                                                                                                                                                                                                    | `30000`                                | Time (ms) the browser may take to answer.                                                                                              |
| `navigation.timeout`                                                                                                                                                                                                                                                     | `30000`                                | Time (ms) a navigation or load-state wait may take.                                                                                    |
| `navigation.waitUntil`                                                                                                                                                                                                                                                   | `"complete"`                           | When `navigateTo` resolves: `"none"`, `"interactive"` or `"complete"`.                                                                 |

### Network

<!-- options -->

| Option                  | Default    | Meaning                                                                      |
| ----------------------- | ---------- | ---------------------------------------------------------------------------- |
| `network.track`         | `true`     | Follow requests. When `false`, `waitForNetworkIdle()` doesn't work.          |
| `network.idleTime`      | `500`      | Time (ms) without requests in flight that counts as idle.                    |
| `network.routeTimeout`  | `30000`    | Time (ms) a `page.route` handler may take before the request is let through. |
| `network.collectBodies` | `false`    | Keep every response body so `response.body()` always works (costs memory).   |
| `network.maxBodySize`   | `10485760` | Largest body (bytes) that is kept.                                           |

### Logs

<!-- options -->

| Option                 | Default      | Meaning                                                                       |
| ---------------------- | ------------ | ----------------------------------------------------------------------------- |
| `logs.capture`         | `"failures"` | Which tests get the page's log in the report: `"off"`, `"failures"`, `"all"`. |
| `logs.failOnPageError` | `false`      | Fail a passing test when the page threw an uncaught exception.                |
| `logs.ignoreErrors`    | `[]`         | Strings or RegExps; matching exceptions never fail a test.                    |

### AI and extensions

<!-- options -->

| Option        | Default      | Meaning                                                                                                                         |
| ------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `ai`          | none         | The default model, secrets and sites for the AI commands. See [`ai` in the config](/framework/reference/cli/#ai-in-the-config). |
| `steps`       | none         | Flow steps of this project, made with `defineStep`. See [Writing a step](/framework/reference/flow-steps/).                     |
| `fixtures`    | none         | Your tests made with `test.extend()`. See [Fixtures](#fixtures).                                                                |
| `fixturesDir` | `"fixtures"` | Folder of [fixtures made in the app](/framework/write-tests/fixtures/#fixtures-made-in-the-app).                                |

## Use options

`use` also takes the options of `test.use()`, which then apply to every test:

```ts
export default defineConfig({
  use: {
    locale: "nl-NL",
    timezone: "Europe/Amsterdam",
    extraHTTPHeaders: { "x-env": "test" },
  },
});
```

The options are on [Fixtures and hooks](/framework/write-tests/fixtures/#use-options). Layers, the later winning key by key:

1. the config's `use`;
2. the environment's;
3. the group's ([Group use](#group-use));
4. `test.use()` around the test;
5. the test's [own `use`](/framework/write-tests/fixtures/#a-tests-own-use-options).

The recorder, the [AI agent](/framework/use-with-ai/agent/) and the [MCP server](/framework/use-with-ai/mcp-server/) use them too, except a group's.

## Fixtures

`fixtures` lists the extended tests of the project:

```ts
import { test as shop } from "./fixtures/shop";

export default defineConfig({ fixtures: [shop] });
```

`use.fixtures` can name these and the [fixtures made in the app](/framework/write-tests/fixtures/#fixtures-made-in-the-app). See [Your own fixtures](/framework/write-tests/fixtures/#your-own-fixtures).

## Environment options

Each entry of `environments` can set:

| Option           | Meaning                                                              |
| ---------------- | -------------------------------------------------------------------- |
| `baseURL`        | Overrides the project `baseURL`                                      |
| `timeout`        | Overrides the project `timeout`                                      |
| `expect.timeout` | Overrides `expect.timeout`                                           |
| `variables`      | Test data available as `env.<name>` in tests. Never put secrets here |
| `headless`       | Overrides `use.headless`                                             |
| `use`            | [Use options](#use-options) for this environment                     |

`use: { fixtures: { name: false } }` turns a fixture off in that environment. See [Fixtures and hooks](/framework/write-tests/fixtures/#attaching-fixtures-with-usefixtures).

## Web server

`webServer` starts your app for the run. One object or a list:

```ts
webServer: {
  command: "npm run start",           // a shell command, run in the project folder
  url: "http://localhost:3000/",      // ready when this answers; or `port: 3000`
  reuseExistingServer: !process.env.CI,
},
```

| Field                 | Default                                | Meaning                                                     |
| --------------------- | -------------------------------------- | ----------------------------------------------------------- |
| `command`             | required                               | Shell command that starts the server                        |
| `url` or `port`       | one is required                        | Ready once `url` answers, or `port` accepts connections     |
| `cwd`                 | the project folder                     | Working folder of the command                               |
| `env`                 | none                                   | Extra environment variables                                 |
| `timeout`             | `60000`                                | Milliseconds the server may take to be ready                |
| `reuseExistingServer` | `false`                                | Use a server that is already running                        |
| `stdout`, `stderr`    | `"ignore"`, `"pipe"`                   | Show the server's output or not                             |
| `ignoreHTTPSErrors`   | `false`                                | Accept a bad certificate while waiting for an `https` `url` |
| `gracefulShutdown`    | `{ signal: "SIGTERM", timeout: 5000 }` | How the server is stopped at the end                        |

- Servers start before the first test and stop at the end, also when the run fails or you press Ctrl-C.
- A server that doesn't get ready fails the run, with the last lines of its output.
- `command` gets the environment that started the run, plus `env`. A `PORT` in that environment (for example in the terminal that started the SAMURAI app) reaches your server too. If your server reads `PORT`, set it in `env` to the port of `url`: `env: { PORT: "3000" }`.
- Without a `baseURL`, the first server's address becomes the base URL.
- The recorder starts them too, but uses a server that already answers, whatever `reuseExistingServer` says. `list` and flows don't start servers.
- There are no separate pre-start scripts. Put setup steps in `command` (`npx prisma generate && npm run dev`, `npm run db:migrate && npm run start`), or in your app's own `predev` script.

### On SAMURAI's cloud runners

A runner installs the project's dependencies, then starts `webServer`, then runs the tests.

- On SAMURAI's hosted runners install scripts don't run: `preinstall`, `install` and `postinstall`, in your project and in every dependency. A package that builds or downloads its native part at install time (sharp, prisma's client, esbuild) can then fail. Put that step in `command`, or run on your own runner.
- On hosted runners the browser reaches `localhost` only on the ports of the servers the run started, and only while those servers listen there. A local address (`localhost`, `127.0.0.1`) needs no verification.
- Hosted runners start your app only on a paid plan, or when the organisation has a verified address.
- A hosted run that keeps its CPUs busy for 10 minutes without a break is stopped, as is one that sends more than 2 GB out.

## Global setup and teardown

`globalSetup` and `globalTeardown` run once per run. Give a module path or a function.

```ts
// samurai.config.ts
export default defineConfig({
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
});

// global-setup.ts
import type { GlobalHookConfig } from "@revektory/samurai-framework";
export default async function (config: GlobalHookConfig) {
  process.env.TEST_USER = await createUser(config.baseURL);
  return async () => deleteUser(process.env.TEST_USER!); // optional: runs as teardown too
}
```

- The function gets the config, with the run's `baseURL` and `environment`.
- Variables it sets in `process.env` reach the tests.
- Order: servers start, `globalSetup`, the tests, its returned function, `globalTeardown`, servers stop.
- Teardown runs even when tests fail or the run is aborted.

## Groups

`groups` names sets of tests. Run one with `samurai run --group <name>` or `runTests({ group })`.

```ts
groups: [
  { name: "checkout", src: "./src/checkout" },                 // every *.spec.ts below that folder
  { name: "api", testMatch: "**/api-*.spec.ts" },              // a glob, relative to `src` (default `srcDir`)
  { name: "smoke", tests: [{ file: "login.spec.ts", title: "Login > works" }] },
],
```

| Field       | Meaning                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `name`      | What `--group` takes                                                                             |
| `src`       | Folder to search. Default `srcDir`                                                               |
| `testMatch` | Glob below `src`. Default `**/*.spec.ts`                                                         |
| `tests`     | Tests picked by hand: `file` and full `title`. Overrides `src` and `testMatch`                   |
| `browsers`  | The group's own [browsers](/framework/run-tests/browsers/#choose-the-browsers)                   |
| `use`       | The group's own options: see [Group use](#group-use)                                             |
| `workers`   | `1`: run the group's tests one at a time (see [Workers](/framework/run-tests/parallel/#workers)) |

### Selecting several groups

Repeat `--group`: `--group phone --group tablet`. A test in two selected groups runs once per group, with that group's options.

### Group use

A group's `use` takes the [use options](/framework/write-tests/fixtures/#use-options) and `viewport`, but not `headless` or `strictSelectors`. It's how you port a Playwright project: [Come from Playwright](/framework/get-started/from-playwright/).

```ts
groups: [
  { name: "phone", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { name: "desktop", browsers: ["firefox", "chrome"], use: { viewport: { width: 1440, height: 900 } } },
],
```

It applies only when the group is selected with `--group`. `testInfo.project.name` is the group's name.

## Command-line flags

```sh
npx samurai run --env staging --timeout 60000 --expect-timeout 10000
```

| Flag                    | Meaning                               | Also                  |
| ----------------------- | ------------------------------------- | --------------------- |
| `--env <name>`          | Environment to run against            | `SAMURAI_ENV=<name>`  |
| `--timeout <ms>`        | Per-test timeout                      |                       |
| `--expect-timeout <ms>` | Retry time for actions and assertions |                       |
| `--workers <n\|n%>`     | Tests that run at the same time       | `SAMURAI_WORKERS=<n>` |
| `--retries <n>`         | Times a failing test is run again     | `SAMURAI_RETRIES=<n>` |

`SAMURAI_DOM_SNAPSHOT` overrides `domSnapshot` for one run. Every flag is in [Command line](/framework/reference/cli/).

## Precedence

For timeouts, the first that is set wins:

1. the command-line flag (`--timeout`, `--expect-timeout`)
2. the environment (`environments.<name>.timeout`, `.expect.timeout`)
3. the project (`timeout`, `expect.timeout`)
4. the built-in default (30 000 and 5000 ms)

- `workers` and `retries`: the flag, then `SAMURAI_WORKERS` / `SAMURAI_RETRIES`, then the config.
- `baseURL`: the environment, then the project.
- A `{ timeout }` on one call always wins for that call.

## Choosing the environment

1. `--env` (or `SAMURAI_ENV`)
2. `defaultEnvironment`
3. the only environment, when exactly one is defined
4. with no `environments` at all, an implicit environment called `default`

Otherwise the run stops and lists the environments.
