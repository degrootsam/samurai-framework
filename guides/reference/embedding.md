---
title: "Embedding in your own app"
description: "The TypeScript API for your own program: run tests, follow events, and read and edit specs as steps"
---

Use the framework from your own program, such as a script, a CI tool or an editor.

## Install

```sh
npm install @revektory/samurai-framework tsx
```

- The package is ESM only, and the project needs `"type": "module"`.
- Specs and the config are TypeScript, so run your program under `tsx` (`node --import tsx ...`).
- Run one test run at a time per process.

## Entry points

| Import                                      | Gives you                                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| `@revektory/samurai-framework`              | What specs import: `test`, `expect`, `defineConfig`, `defineStep`           |
| `@revektory/samurai-framework/runner`       | `runTests`, `listTests`, `listGroups`, `listFixtures`, `checkFixture`       |
| `@revektory/samurai-framework/steps`        | Read and edit specs as steps: `parseSpec`, `applyEdit`, `stepToSource`      |
| `@revektory/samurai-framework/recorder`     | `recordSpec` and the recorder                                               |
| `@revektory/samurai-framework/agent`        | The [AI agent](/framework/use-with-ai/agent/): `runAgent`, `explainFailure` |
| `@revektory/samurai-framework/mcp`          | The [MCP server](/framework/use-with-ai/mcp-server/)                        |
| `@revektory/samurai-framework/project`      | `loadConfig`, and helpers to add variables and secrets                      |
| `@revektory/samurai-framework/browser`      | `Browser`, `BrowserContext`, `Page`                                         |
| `@revektory/samurai-framework/browsers`     | Install and check browsers: `installBrowser`, `browserStatus`               |
| `@revektory/samurai-framework/flows`        | Read and check [flows](/framework/run-tests/flows/)                         |
| `@revektory/samurai-framework/flows/run`    | Run flows: `runFlowInProject`                                               |
| `@revektory/samurai-framework/flows/steps`  | [Flow steps](/framework/reference/flow-steps/): `defineStep`, `listSteps`   |
| `@revektory/samurai-framework/init`         | `initProject`, what `samurai init` does                                     |
| `@revektory/samurai-framework/migrate`      | `migrateProject`, what `samurai migrate` does                               |
| `@revektory/samurai-framework/capabilities` | `CAPABILITIES`: what this version can do                                    |

Types ship with the package. Import only from these entry points.

## Running tests from code

```ts
import { runTests } from "@revektory/samurai-framework/runner";

const summary = await runTests({
  projectDir: "/work/shop",
  environment: "staging",
  headless: true,
  grep: "coupon", // or testNames, files, group
  onEvent: (event) => {
    // run-start, test-start, test-end, run-end
  },
});
console.log(summary.status); // "success" or "failed"
```

| Option                        | Does                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| `projectDir`                  | The project folder                                                                  |
| `environment`                 | The environment to run in                                                           |
| `testNames`, `grep`, `files`  | Which tests                                                                         |
| `group`                       | One group or a list                                                                 |
| `inputs`                      | Values for the tests' [inputs](/framework/write-tests/organise/#inputs-and-outputs) |
| `workers`, `retries`, `shard` | As on the [command line](/framework/reference/cli/#samurai-run)                     |
| `timeout`, `expectTimeout`    | Time limits                                                                         |
| `headless`, `port`            | The browser                                                                         |
| `outputDir`, `reportPath`     | Where the report goes                                                               |
| `quarantine`                  | `false` ignores the [quarantine list](/framework/run-tests/parallel/#quarantine)    |
| `signal`                      | An `AbortSignal` to stop the run                                                    |

Good to know:

- A result is `"success"`, `"failed"` or `"skipped"`. Treat any other status as neutral.
- With retries, `test-start` comes once per attempt and `test-end` once. Key a test by `file`, `name`, `browser` and `group`.
- A quarantined failure has `quarantined: true` and doesn't fail the run.
- With [`forbidOnly`](/framework/run-tests/ci/#forbidonly), a `.only` makes `runTests` reject before it starts.
- Firefox must be installed first. Offer it with `installBrowser("firefox", { onProgress })`.

`listTests({ projectDir })` returns every test with its `id`, `name`, `file`, inputs and outputs.

## Capabilities and the resolved config

An app that loads each project's own copy of the framework meets several versions. Ask that copy what it can do instead of checking version numbers:

```ts
import { CAPABILITIES } from "@revektory/samurai-framework/capabilities";
CAPABILITIES.testIds; // true
```

A missing flag means "not supported".

`loadConfig({ projectDir, env })` from `/project` returns the config as a run uses it, with every default filled in, as plain JSON. Pass `written: true` to also get the config as the file states it, for an editor.

## Or use the command

`samurai run --json` prints the same events as JSON lines, and `samurai list --json` lists the tests. Spawn the command if you'd rather not run the framework in your own process. See [Command line](/framework/reference/cli/).

## Steps

A test body can be read as a list of steps. The [recorder](/framework/write-tests/recorder/) writes these:

| Step                                             | Source                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| `goto`                                           | `await page.goto("/login");`                                         |
| `click`                                          | `await page.getByRole("button", { name: "Save" }).click();`          |
| `fill`                                           | `await page.getByLabel("Email").fill("a@b.c");`                      |
| `press`                                          | `await page.getByLabel("New todo").press("Enter");`                  |
| `check`, `uncheck`, `hover`, `dblclick`, `clear` | `await page.getByLabel("Agree").check();`                            |
| `selectOption`                                   | `await page.getByLabel("Country").selectOption({ value: "nl" });`    |
| `setInputFiles`, `dropFiles`                     | `await page.getByLabel("Avatar").setInputFiles("files/avatar.png");` |
| `expect`, `expectPage`                           | `await expect(locator).toHaveText("Saved");`                         |
| `saveOutput`                                     | `await outputs.save("orderId", page.getByTestId("order"));`          |
| `waitForNetworkIdle`, `waitForTimeout`           | `await page.waitForTimeout(2000);`                                   |
| `screenshot`                                     | `await page.screenshot({ name: "after-sign-in" });`                  |
| `custom`                                         | Any other statement, kept as it is                                   |

- A value can be text, `env.name`, `secrets.NAME`, `inputs.name` or a fixture output such as `order.id`.
- A step for some browsers is written in an `if` on `browserName`.
- Anything the codec doesn't recognise stays a `custom` step. Nothing is lost.

## The codec

```ts
import {
  applyEdit,
  parseSpec,
  stepToSource,
} from "@revektory/samurai-framework/steps";

const tests = parseSpec(source);
tests[0].name; // "Login > signs in"
tests[0].steps[1].step; // { kind: "click", locator: { ... } }

stepToSource({ kind: "goto", url: "/home" }); // 'await page.goto("/home");'

const next = applyEdit(source, {
  op: "replace",
  test: 0,
  index: 0,
  step: { kind: "goto", url: "/home" },
});
```

| Edit          | Does                             |
| ------------- | -------------------------------- |
| `replace`     | Rewrites one step                |
| `insert`      | Adds a step at `index`           |
| `remove`      | Removes a step                   |
| `move`        | Moves a step from `from` to `to` |
| `remove-test` | Removes a whole test             |
| `declare`     | Sets a test's inputs and outputs |

Only the touched statement changes. Formatting and comments elsewhere stay as they are.

## Fixtures from code

From `/runner`:

- `listFixtures({ projectDir })`: the project's fixtures, see [the catalog](/framework/write-tests/fixtures/#describing-a-fixture-for-the-catalog).
- `checkFixture({ projectDir, name, environment })`: what `samurai fixtures check` does. Returns the status, outputs and a log.
- `fixtureUses({ projectDir })`: which tests, groups and flows use each fixture.

From `/steps`: `renameFixture(source, from, to)` and `removeFixture(source, name)` change a spec's text.

## Recording

```ts
import { recordSpec } from "@revektory/samurai-framework/recorder";

const result = await recordSpec({
  file: "tests/login.spec.ts",
  create: "signs in",
  signal,
});
```

It does what [`samurai record`](/framework/reference/cli/#samurai-record-spec) does, and resolves when the window closes, Stop is pressed or `signal` aborts.

- `onStatus` reports recording or paused.
- `use: { fixtures: { order: true } }` records with fixtures set up.
- `at` records from the middle of a test, after replaying the steps before it.
- `loginCheck` lets the person pick the login check of an [auth fixture](/framework/write-tests/fixtures/#fixtures-made-in-the-app) from the toolbar; `onLoginCheck` gets its locator.

What gets recorded is in [Recorder](/framework/write-tests/recorder/#what-it-records).
