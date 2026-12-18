---
title: "Command line"
description: "Every samurai command and option, and the exit codes"
---

Run `samurai` in the project folder, the one with `samurai.config.ts`.

```sh
npx samurai                        # run the tests (the same as samurai run)
npx samurai run login              # run the spec files with "login" in their path
npx samurai list                   # list the tests without running them
npx samurai record                 # open a browser and record what you do into a spec
npx samurai plan "sign in"         # let an AI agent write a test plan
npx samurai generate "sign in"     # let an AI agent write a test
npx samurai flow checkout          # run a flow
npx samurai fixtures check order   # set one fixture up and tear it down
npx samurai init                   # set up a project
npx samurai install                # download the browsers tests run on
npx samurai mcp                    # serve the project to an AI client
npx samurai cloud run --env staging --publish --wait   # run in the SAMURAI cloud, from CI
npx samurai migrate                # move a project to the framework's new npm name
```

`samurai --help` lists the commands, and `samurai run --help` the options of one.

## Questions

At a terminal, a command asks for what you left out, then prints the full command for next time:

```text
$ npx samurai record
Which spec file?  tests/login.spec.ts
Which test?       + a new test
Title of the new test  signs in
Same as: samurai record tests/login.spec.ts "signs in"
```

It never asks in CI, without a terminal, with `--json` or `--no-input`, or with `SAMURAI_NO_INPUT=1`. A missing value is then an error that says what to type.

## Short and long forms

| Short | Long        |
| ----- | ----------- |
| `-e`  | `--env`     |
| `-g`  | `--grep`    |
| `-b`  | `--browser` |
| `-w`  | `--workers` |
| `-u`  | `--url`     |
| `-y`  | `--yes`     |

Specs are TypeScript, so the command needs [`tsx`](https://tsx.is) in the project (`npm install --save-dev tsx`). `samurai init` adds it.

## `samurai run`

```sh
npx samurai run checkout -e staging -g coupon
```

Words after `run` pick spec files by (part of) their path: `samurai run checkout` runs `tests/checkout.spec.ts` and everything in `tests/checkout/`.

| Option                        | Meaning                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `-e`, `--env <name>`          | The environment (or `SAMURAI_ENV`)                                                                                          |
| `--file <spec>`               | Only this spec file, by exact path. Repeatable                                                                              |
| `--group <name>`              | Only the tests of this [group](/framework/reference/configuration/#groups). Repeatable                                      |
| `-g`, `--grep <text>`         | Only tests whose full name contains the text                                                                                |
| `-b`, `--browser <name>`      | `firefox` or `chrome`, instead of the config's [`browsers`](/framework/run-tests/browsers/#choose-the-browsers). Repeatable |
| `--timeout <ms>`              | Time one test may take                                                                                                      |
| `--expect-timeout <ms>`       | Time actions and checks retry                                                                                               |
| `--headless`, `--no-headless` | Without or with a window. Default: [headless on CI](/framework/run-tests/browsers/#headless)                                |
| `--port <n>`                  | The browser's debugging port (default 9223)                                                                                 |
| `-w`, `--workers <n\|n%>`     | Tests at the same time: a number or `50%`. Default: half the CPUs                                                           |
| `--retries <n>`               | Run a failing test again up to `n` times. Default 0                                                                         |
| `--no-quarantine`             | Let [quarantined](/framework/run-tests/parallel/#quarantine) tests fail the run                                             |
| `--shard <current/total>`     | One slice of the tests: `--shard=2/4`. See [Sharding](/framework/run-tests/parallel/#sharding)                              |
| `--json`                      | JSON lines instead of readable output (below)                                                                               |
| `--no-input`                  | Never ask; see [Questions](#questions)                                                                                      |

Output:

```text
Running 3 tests against staging
  ✔ Checkout > applies a coupon (2.2s)
  ✖ Checkout > rejects an expired coupon (5.0s)
  ✔ Checkout > guest can pay (3.1s, passed on retry 2)

Checkout > rejects an expired coupon
    expect(locator).toHaveText
      locator: testid="coupon-error"
      expected: "Coupon expired"
      received: ""
    /work/shop/tests/checkout.spec.ts

1 failed, 2 passed (1 flaky) (10.3s)
```

- With several browsers, each line ends with `[firefox]` or `[chrome]`.
- With several workers, lines come in the order tests finish.
- Quarantined failures are marked `(quarantined)` and don't fail the run.
- Skipped tests show as a dash with the reason.
- The full report is in `result/report.json`.

### Exit codes

| Code | Meaning                                                  |
| ---- | -------------------------------------------------------- |
| 0    | No selected test failed (skipped tests are not failures) |
| 1    | A test failed, timed out or the run aborted              |
| 2    | Usage or configuration error (message on stderr)         |

### `--json`

One JSON object per line on stdout:

```json
{"type":"run-start","environment":"staging","total":2,"browsers":["firefox"]}
{"type":"test-start","name":"Checkout > applies a coupon","file":"…","browser":"firefox"}
{"type":"test-step","name":"Checkout > applies a coupon","file":"…","browser":"firefox","step":1,"total":4}
{"type":"test-end","name":"Checkout > applies a coupon","file":"…","browser":"firefox","result":{"status":"success","…":"…"}}
{"type":"run-end","summary":{"status":"success","…":"…"}}
```

A retried test has a `test-start` per attempt and one `test-end`. Logs go to stderr.

## `samurai list`

Lists the tests without running them. Takes the same file words and `--env`, `--file`, `--grep`, `--group` and `--browser` as `run`, plus `--no-input` and `--json`.

```text
Checkout > applies a coupon
    /work/src/tests/checkout.spec.ts
Checkout > coupon on staging [fixme: broken on staging]
    /work/src/tests/checkout.spec.ts
```

## `samurai record <spec>`

Opens a browser on your site and writes what you do into a spec. Stop with the toolbar's Stop, Ctrl+C or by closing the window.

```sh
npx samurai record login "signs in" -e staging
```

- `login` means `login.spec.ts` in `srcDir`; it's created if needed.
- The title adds a test, or records into the test with that title.
- It records in the config's first browser, or `--browser`.

```text
  + await page.goto("/login");
Recording. Alt+click an element to assert on it. Press Stop in the toolbar, Ctrl+C or close the window to stop.
  + await page.getByRole("textbox", { name: "Email" }).withFallbacks(page.getByLabel("Email"), page.getByCss("#email")).fill("sam@example.com");
  ~ await page.getByRole("textbox", { name: "Email" }).withFallbacks(...).fill("sam@example.com!");
  + await page.getByRole("button", { name: "Sign in" }).click();
  + await page.waitForNetworkIdle();
  + await expect(page.getByTestId("welcome")).toHaveText("Welcome back");
  + await page.getByLabel("Avatar").setInputFiles("files/avatar.png");

Recorded 6 steps into "signs in" in /work/shop/tests/login.spec.ts
```

`+` is a new step, `~` a changed one. See [Recorder](/framework/write-tests/recorder/) for the [toolbar](/framework/write-tests/recorder/#the-toolbar) and what gets recorded.

| Option                     | Meaning                                                                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[title]`, `--new <title>` | Add a test with this title to the file, creating the file when it doesn't exist                                                                                        |
| `--test <name\|index>`     | Record into this test: its full name, a part of it that is unique, or its index in the file, counting skipped and focused tests. Not needed when the file has one test |
| `--at <n>`                 | Insert from step `n`. Default: after the test's last step                                                                                                              |
| `-u`, `--url <url>`        | The page to start on. Default: the environment's `baseURL`; without one the window starts blank                                                                        |
| `-e`, `--env <name>`       | Environment (base URL, and where secrets are read from)                                                                                                                |
| `-b`, `--browser <name>`   | The browser to record in. Default: the first of the config's `browsers`                                                                                                |
| `--port <n>`               | The browser's debugging port (default 9223)                                                                                                                            |
| `--no-input`               | Never ask a question                                                                                                                                                   |
| `--json`                   | One JSON event per line (`{ "op": "insert" \| "replace", "index", "step" }`) instead of the readable lines                                                             |

- Passwords are recorded as `secrets.<NAME>`, and the command tells you which secrets to set.
- Uploaded files are saved in `files/`. See [Files](/framework/write-tests/recorder/#files).
- With `--at`, the test's earlier steps are replayed first.
- Recording always opens a window; `--headless` is refused.

## `samurai generate "<goal>"`

Lets an AI agent write a test. Setup, models and safety are on [AI agent](/framework/use-with-ai/agent/).

```sh
npx samurai generate "sign in as the owner"
npx samurai generate plans/register.plan.md
```

The goal names the new spec file and test. A plan from [`samurai plan`](#samurai-plan-goal) gives both. Defaults come from [`ai` in the config](#ai-in-the-config).

| Option                                                     | Meaning                                                                                                                                                                          |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--file <spec>`                                            | The spec to write into. Default: a new file named after the goal                                                                                                                 |
| `--new <title>`                                            | Add a test with this title (creates the file if needed). Default, in a file that does not exist yet: the goal                                                                    |
| `--test <name\|index>`                                     | Write into this test; not needed when the file has one                                                                                                                           |
| `--at <n>` (or `--continue-at`)                            | With `--test`: replay the test's first `n` steps, then write the agent's after them (0 = at the start); see [Continuing a test](/framework/use-with-ai/agent/#continuing-a-test) |
| `--plan <plan.md>`                                         | Follow a plan from `samurai plan`                                                                                                                                                |
| `-u`, `--url <url>`                                        | Page to start on (default: the environment's `baseURL`)                                                                                                                          |
| `--model <provider:name>`                                  | `anthropic`, `openai` or `openai-compatible`; default `SAMURAI_AI_MODEL`, then `ai.model`                                                                                        |
| `--no-verify`                                              | Do not run the test once it is written; see [The test is run](/framework/use-with-ai/agent/#the-test-is-run)                                                                     |
| `--ask-before-send`                                        | Hold every request that sends data until you allow it; see [Asking before a form is sent](/framework/use-with-ai/agent/#asking-before-a-form-is-sent)                            |
| `--max-steps <n>`                                          | Most model calls (default 40)                                                                                                                                                    |
| `--yes-origin <origin>`                                    | A site the agent may open without asking, besides `ai.origins`. Repeatable                                                                                                       |
| `--secret <NAME>`                                          | A secret the agent may type, besides `ai.secrets`; it never sees the value. Repeatable                                                                                           |
| `--secret-site <NAME=site>`                                | A site the secret is typed on without asking, besides `ai.secretSites` (default: the environment's `baseURL`). Repeatable                                                        |
| `--secret-field <css>`                                     | A field whose value is never shown to the model. Repeatable                                                                                                                      |
| `--pictures`                                               | Let the agent look at screenshots. Off by default                                                                                                                                |
| `--env`, `--browser`, `--port`, `--headless`, `--no-input` | As for `samurai run`                                                                                                                                                             |
| `--json`                                                   | One JSON event per line                                                                                                                                                          |

Exit code: 0 finished, 1 stopped or hit a limit, 2 usage or configuration error.

### `ai` in the config

What `generate`, `plan` and `mcp` need on every run goes in `samurai.config.ts`, so you don't type it:

```ts
export default defineConfig({
  ai: {
    model: "anthropic:claude-sonnet-5-5",
    secrets: ["PASSWORD"], // names only, never values
    secretSites: { PASSWORD: ["https://login.example"] },
    origins: ["https://login.example"],
  },
});
```

- `secrets`, `secretSites` and `origins` work like `--secret`, `--secret-site` and `--yes-origin`, for every run. Flags add to them.
- A secret is typed without asking only on its own sites, else the environment's `baseURL`.

## `samurai plan "<goal>"`

Lets an AI agent explore a page and write a test plan. It asks before it sends any form. See [Planning a test](/framework/use-with-ai/agent/#planning-a-test).

```sh
npx samurai plan "register with the Pro plan" -u http://localhost:5180/forms
```

| Option                                                                                                         | Meaning                                                                       |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `--out <plan.md>`                                                                                              | The plan file. Default: `plans/<goal>.plan.md`                                |
| `--force`                                                                                                      | Replace `--out` if it exists                                                  |
| `--url`, `--model`, `--max-steps`, `--yes-origin`, `--secret`, `--secret-site`, `--secret-field`, `--pictures` | As for `samurai generate`                                                     |
| `--env`, `--browser`, `--port`, `--headless`, `--no-input`, `--json`                                           | As for `samurai generate`; `--json` events add `plan-step` and have no `step` |

Exit codes as for `generate`.

## `samurai mcp`

Connects an AI client such as Claude Code or Cursor to your project. See [MCP server](/framework/use-with-ai/mcp-server/).

```sh
claude mcp add samurai -- npx samurai mcp
```

Set the secrets and sites it may use in [`ai` in the config](#ai-in-the-config).

Options: `--env`, `--browser`, `--headless` / `--no-headless`, `--port`, `--yes-origin`, `--secret`, `--secret-site`, `--secret-field`, `--timeout`, `--expect-timeout`.

## `samurai flow`

```sh
npx samurai flow <flow>... [options]        # run, the same as flow run
npx samurai flow list                       # the flows in ./flows, with names and node counts
npx samurai flow check [<flow>...]          # validate without running (all flows when none is given)
npx samurai flow run <flow>... [options]    # run, in the order given
npx samurai flow run --all [options]        # run every flow in ./flows, by file name
```

- A flow is an id (`flows/<id>.flow.json`) or a path.
- `run` takes `--env`, `--headless`/`--no-headless`, `--timeout`, `--expect-timeout`, `--port`, `--workers`, `--retries`, `--allow-unsupported` and `--json`, like `samurai run`. `--no-input` never asks.
- `check` takes `--env`, `--allow-unsupported` and `--json`. `list` takes `--json`.
- Reports go to `result/flows/<id>.json`.
- Exit code: 0 passed, 1 failed, 2 usage or flow-file error.

See [Flows](/framework/run-tests/flows/).

## `samurai fixtures`

```sh
npx samurai fixtures                          # the project's fixtures (the same as fixtures list)
npx samurai fixtures check <name> [options]   # set one up and tear it down, and print what happened
```

- `list` shows each fixture with its kind, scope and outputs.
- `check` sets one fixture up and cleans it up, then shows what happened:

```text
✔ order in staging: passed (0.4s)
  ✔ setup passed (0.3s) POST /orders
  ✔ teardown passed (0.1s) DELETE /orders/o-42

Outputs:
  id = "o-42"
  token = ••••

Log:
  14:02:11  POST /orders → 201
  14:02:11  DELETE /orders/o-42 → 204
```

Options: `--env`, `--browser`, `--headless` / `--no-headless`, `--port`, `--json` and `--no-input`. Setup and cleanup run for real. Exit code: 0 passed, 1 failed, 2 usage error.

## `samurai install`

```sh
npx samurai install            # the browsers of the config
npx samurai install chrome     # this one
```

Downloads the browsers your config uses, or the ones you name. Once per machine.

## `samurai browsers`

Manages the downloaded browsers (see [Install the browsers](/framework/run-tests/browsers/#install-the-browsers)).

```sh
npx samurai browsers                          # same as `list`
npx samurai browsers list                     # the pinned builds, and other builds in the cache
npx samurai browsers install [firefox|chrome|all]
npx samurai browsers uninstall <name> [--build <id>]
npx samurai browsers uninstall --unused
```

- `uninstall --unused` frees space from browsers this version no longer uses. Projects on other versions may still need them.

| Code | Meaning                                                                 |
| ---- | ----------------------------------------------------------------------- |
| 0    | Done                                                                    |
| 1    | Unknown browser (`Unknown browser "x". Choose firefox, chrome or all.`) |
| 2    | Usage error, such as `uninstall` without a name                         |

## `samurai cloud`

Publishes the tests to the SAMURAI cloud and runs them there, from CI. See [Run in the SAMURAI cloud](/framework/run-tests/ci/#run-in-the-samurai-cloud).

```sh
npx samurai cloud publish                               # publish the tests from this folder
npx samurai cloud run --env staging                     # run the latest published version
npx samurai cloud run --env staging --publish --wait    # publish, run and wait for the result
```

| Option                        | Meaning                                                                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-e`, `--env <name>`          | The environment to run on. Required for `run`                                                                                                            |
| `--group <name>`              | Only the tests of this group                                                                                                                             |
| `-b`, `--browser <name>`      | `chrome` or `firefox`; repeatable                                                                                                                        |
| `--runs-on <hosted\|company>` | Where the run goes. Without it, SAMURAI picks: your company’s runners when one is online, otherwise SAMURAI’s hosted runners when they can take the run. |
| `--publish`                   | Publish first, then run that version                                                                                                                     |
| `--wait`                      | Follow the run until it ends                                                                                                                             |
| `--commit <sha>`              | The commit to show, instead of the CI's own                                                                                                              |
| `--ref <name>`                | The branch or tag to show, instead of the CI's own                                                                                                       |
| `--ci-url <url>`              | The CI job to link to, instead of the CI's own                                                                                                           |

`SAMURAI_TOKEN` is the project API token (required). `SAMURAI_SERVER` is the cloud's address (default `https://app.samuraitesting.com`).

Exit codes: 0 passed (or queued, without `--wait`) · 1 a test failed · 2 a mistake: nothing ran · 3 the run didn't finish.

## `samurai init [folder]`

Creates a project. It never overwrites a file.

```sh
npx @revektory/samurai-framework init my-tests
```

At a terminal it asks for the folder and your site's address, then offers to install everything and run the example.

| Option              | Meaning                                                                   |
| ------------------- | ------------------------------------------------------------------------- |
| `-u`, `--url <url>` | The address of the site to test: the `baseURL` of the `local` environment |
| `-y`, `--yes`       | Install everything and run the example, without asking                    |
| `--no-input`        | Never ask a question; only write the files                                |

| File                                 | Content                                                                      |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| `package.json`                       | `npm test` runs your tests                                                   |
| `samurai.config.ts`                  | `srcDir: "./tests"`, one `local` environment                                 |
| `tests/example.spec.ts`              | A first test                                                                 |
| `.env.example`                       | Where secrets go                                                             |
| `.gitignore`                         | `node_modules`, `result`, `logs`, `browsers`, `.env.*`                       |
| `AGENTS.md`                          | Notes for coding agents; add your own                                        |
| `.mcp.json`                          | Connects Claude Code to the [MCP server](/framework/use-with-ai/mcp-server/) |
| `.claude/skills/`, `.agents/skills/` | The `samurai-tests` [skill](/framework/use-with-ai/mcp-server/#the-skill)    |

It uses the package manager you started it with (npm, pnpm, yarn or bun).

## `samurai migrate [folder]`

Moves a project from the old package name `@itmetsam/samurai-framework` (up to 0.22) to `@revektory/samurai-framework`. It updates `package.json` and the imports, and lists the files it changed. Then run `npm install`.

A project still on the old version runs it with `npx -p @revektory/samurai-framework samurai migrate`.

## Logging

The console shows warnings and errors. Everything goes to `logs/combined.log`. Set `SAMURAI_LOG_LEVEL=debug` for more.

## Other

`samurai --help` prints the commands, `samurai <command> --help` a command's options and `samurai --version` the version.
