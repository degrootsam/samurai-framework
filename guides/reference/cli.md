---
title: "Command line"
description: "Every samurai command and option, and the exit codes"
---

The package installs a `samurai` command. Run it in the project folder, the one holding `samurai.config.ts`.

A `samurai` installed globally (or linked) hands over to the project's own copy of the framework when the project has one, so the command always matches the version the specs import.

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
npx samurai migrate                # move a project to the framework's new npm name
```

`samurai --help` lists the commands, and `samurai run --help` the options of one.

## Questions

At a terminal, a command asks for what it needs and you did not type: which spec file to record into, which environment to use when the config has several and no `defaultEnvironment`, the goal of a test to generate. Then it prints the command line that asks nothing:

```text
$ npx samurai record
Which spec file?  tests/login.spec.ts
Which test?       + a new test
Title of the new test  signs in
Same as: samurai record tests/login.spec.ts "signs in"
```

It never asks when input or output is not a terminal, when `CI` is set, with `--json` or `--no-input`, with `SAMURAI_NO_INPUT=1` in the environment (for a script or an AI agent that does run in a terminal), or in `samurai mcp`. What is missing is then an error (exit code 2) that says what to type. Ctrl+C at a question stops the command with exit code 130.

## Short and long forms

`-e` is `--env`, `-g` is `--grep`, `-b` is `--browser`, `-w` is `--workers`, `-u` is `--url` and `-y` is `--yes`. The long forms, and every command line of earlier versions, keep working. A flag that a command has no use for is accepted and named in a warning on stderr.

Spec files are TypeScript; the command loads them with [`tsx`](https://tsx.is), an optional peer dependency of the package. Install it next to the framework (`npm install --save-dev tsx`); `samurai init` adds it to the project it creates. Without it, every command but `init` and `migrate` stops with a message that says so.

## `samurai run`

```sh
npx samurai run checkout -e staging -g coupon
```

The words after `run` pick spec files: each is the path of a file, or a part of the path of one or more spec files in `srcDir`, in any case. `samurai run checkout` runs `tests/checkout.spec.ts` and everything in `tests/checkout/`. A word that matches no file is an error (exit code 2) that lists the spec files.

| Option                        | Meaning                                                                                                                                                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `-e`, `--env <name>`          | Environment to run against (or `SAMURAI_ENV`)                                                                                                                                                                                                                                                                |
| `--file <spec>`               | Only this spec file, by its exact path relative to the working directory. Repeatable                                                                                                                                                                                                                         |
| `--group <name>`              | Only the tests of this entry of the config's `groups`; an unknown name is an error listing the groups. Combines with `--file` and `--grep`. Repeatable: the union runs, and a test in two groups runs once per group with that group's [`use`](/framework/reference/configuration/#group-use) and `browsers` |
| `-g`, `--grep <text>`         | Only tests whose full name (`describe` titles and test title) contains the text                                                                                                                                                                                                                              |
| `-b`, `--browser <name>`      | Run in this browser (`firefox` or `chrome`) instead of the config's [`browsers`](/framework/run-tests/browsers/#choose-the-browsers). Repeatable: `--browser firefox --browser chrome`                                                                                                                       |
| `--timeout <ms>`              | Time one test may take                                                                                                                                                                                                                                                                                       |
| `--expect-timeout <ms>`       | Time actions and assertions retry                                                                                                                                                                                                                                                                            |
| `--headless`, `--no-headless` | Run the browser without a window, or with one (for `run` and `flow`; `record` always opens a window). Default: [`use.headless`](/framework/run-tests/browsers/#headless), else headless when `CI` is set                                                                                                     |
| `--port <n>`                  | The browser's debugging port (default 9223); with workers, worker `n` of the run uses port + `n`                                                                                                                                                                                                             |
| `-w`, `--workers <n\|n%>`     | Tests that run at the same time: a number from 1 or a share of the CPUs like `50%`. Default: `SAMURAI_WORKERS`, else the config's `workers`, else half the CPUs                                                                                                                                              |
| `--retries <n>`               | Run a failing test again up to `n` times, each with a fresh browser. Default: `SAMURAI_RETRIES`, else the config's `retries`, else 0                                                                                                                                                                         |
| `--no-quarantine`             | Let failures of the tests in `samurai.quarantine.json` fail the run; see [Quarantine](/framework/run-tests/parallel/#quarantine)                                                                                                                                                                             |
| `--shard <current/total>`     | Run one slice of the selected tests, to split a run over machines: `--shard=2/4` is the second of four. Whole files and serial blocks stay together; see [Sharding](/framework/run-tests/parallel/#sharding)                                                                                                 |
| `--json`                      | JSON lines on stdout instead of the human output (below)                                                                                                                                                                                                                                                     |
| `--no-input`                  | Never ask a question; see [Questions](#questions)                                                                                                                                                                                                                                                            |

At a terminal, a run whose browser is not installed offers to download it.

Output:

```text
Running 3 tests against staging
  ✔ Checkout > applies a coupon (2.2s)
  ✖ Checkout > rejects an expired coupon (5.0s)
  ✔ Checkout > guest can pay (3.1s)

Checkout > rejects an expired coupon
    expect(locator).toHaveText
      locator: testid="coupon-error"
      expected: "Coupon expired"
      received: ""
    /work/shop/tests/checkout.spec.ts

1 failed, 2 passed (10.3s)
```

With more than one worker the header says so, and a test's line is printed when that test ends, so the order of the lines can differ from the order of the tests (the summary and `report.json` keep the test order). See [Parallel runs](/framework/run-tests/parallel/#parallel-runs).

```text
Running 6 tests with 3 workers against staging
```

`--workers` must be a whole number from 1 or a percentage like `50%`; anything else is exit code 2 (`--workers must be a whole number from 1 or a percentage like 50%, got "0"`).

With `--retries` a test that fails is run again, and its line says how it ended. A flaky pass is a pass, counted inside the passed:

```text
Running 3 tests against staging
  ✔ Checkout > applies a coupon (2.2s)
  ✔ Checkout > guest can pay (2.1s, passed on retry 2)
  ✖ Checkout > rejects an expired coupon (1.5s, failed after 2 retries)

1 failed, 2 passed (1 flaky) (9.4s)
```

A failure of a test in quarantine ([Quarantine](/framework/run-tests/parallel/#quarantine)) is marked and counted apart; it does not fail the run:

```text
  ✖ Checkout > pays (1.5s) (quarantined)

1 quarantined failure, 2 passed (8.1s)
```

`--retries` must be a whole number from 0; anything else is exit code 2 (`--retries must be a whole number from 0, got "abc"`). A value that starts with `-` needs the `=`, as in `--retries=-1`. See [Retries](/framework/run-tests/parallel/#retries).

With more than one browser each test line ends with its browser, and the header names them:

```text
Running 4 tests against staging in firefox, chrome
  ✔ Checkout > applies a coupon [firefox] (2.2s)
  ✔ Checkout > applies a coupon [chrome] (2.4s)
```

An unknown name is exit code 2: `Unknown browser "edge" in --browser. Choose firefox or chrome.` `--browser` beats the group's and the project's list.

Skipped tests print as a dim dash line with the reason, and are counted at the end (`3 passed, 2 skipped`); see [Skipped tests](/framework/run-tests/reports/#skipped-tests). A run that has a `test.only` while [`forbidOnly`](/framework/run-tests/ci/#forbidonly) is on (the default on CI) stops with exit code 2 before any test starts.

Colour is used when stdout is a terminal (and `NO_COLOR` is not set). The report is still written to `result/report.json`.

### Exit codes

| Code | Meaning                                                  |
| ---- | -------------------------------------------------------- |
| 0    | No selected test failed (skipped tests are not failures) |
| 1    | A test failed, timed out or the run aborted              |
| 2    | Usage or configuration error (message on stderr)         |

### `--json`

One JSON object per line on stdout, the same events `runTests` gives to `onEvent`:

```json
{"type":"run-start","environment":"staging","total":2,"browsers":["firefox"]}
{"type":"test-start","name":"Checkout > applies a coupon","file":"/work/shop/tests/checkout.spec.ts","browser":"firefox"}
{"type":"test-step","name":"Checkout > applies a coupon","file":"…","browser":"firefox","step":1,"total":4}
{"type":"test-end","name":"Checkout > applies a coupon","file":"…","browser":"firefox","result":{"status":"success","duration":2210.8,"…":"…"}}
{"type":"run-end","summary":{"status":"success","environment":"staging","tests":["…"]}}
```

With `--retries`, a test that is run again has a `test-start` for every attempt, with `"retry":1`, `"retry":2`, … on the attempts after the first, and a single `test-end` with the final result (`retry`, `flaky` and `previousAttempts` are in its `result`):

```json
{"type":"test-start","name":"Checkout > guest can pay","file":"…","browser":"firefox"}
{"type":"test-start","name":"Checkout > guest can pay","file":"…","browser":"firefox","retry":1}
{"type":"test-end","name":"Checkout > guest can pay","file":"…","browser":"firefox","result":{"status":"success","retry":1,"flaky":true,"previousAttempts":["…"],"…":"…"}}
```

`test-step` names each step a test gets to (see [Steps of a test](/framework/run-tests/reports/#steps-of-a-test)); a step that never uses the page has none.

stdout carries only these lines; framework logging goes to stderr. That makes the command a simple way for another program to run tests and follow them live.

## `samurai list`

Imports the specs and prints the tests that file words, `--env`, `--file`, `--grep`, `--group` and `--browser` select, as for `run`, without launching a browser. `--no-input` never asks a question. `--json` prints an array of `{ "name", "file" }`, and a `"modifier"` (`"skip"`, `"fixme"` or `"only"`) for a test that has one, also when it comes from a `describe` around it, plus a `"reason"` when the skip or fixme has one. The plain output marks them after the name, with the reason:

```text
Checkout > applies a coupon
    /work/src/tests/checkout.spec.ts
Checkout > old flow [skip]
    /work/src/tests/checkout.spec.ts
Checkout > coupon on staging [fixme: broken on staging]
    /work/src/tests/checkout.spec.ts
```

## `samurai record <spec>`

Opens a browser window on your environment's `baseURL`, and writes what you do into a spec file, step by step, as you do it. Stop with Ctrl+C, by closing the window or with the toolbar's Stop.

```sh
npx samurai record login "signs in" -e staging
```

The spec is a path, or the name of a spec file without `.spec.ts`: `login` is the `login.spec.ts` in `srcDir`, and a new file there when none has that name. The title after it adds a test with that title, or records into the one that has it; `--new` is the same. Without a title the test is the one `--test` names, or the only one in the file. At a terminal, `samurai record` alone asks for all of it.

It records in the first of the config's `browsers`; `--browser chrome` picks another. A recording uses one browser, so `--browser` twice is an error; replay is where the second one comes in.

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

`+` is a new step, `~` a step that was rewritten (typing grows one `fill`). The page shows a [toolbar](/framework/write-tests/recorder/#the-toolbar) with Pause, Assert, Insert, Wait, Screenshot and Stop. Pausing or resuming prints `Paused` or `Recording`. If the toolbar can't load on a page, the command prints `The toolbar couldn't load on this page. Alt+click still records assertions.` once. What each action becomes, and what isn't recorded yet, is in [Recorder](/framework/write-tests/recorder/).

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

Details:

- The file is rewritten after every step, as a minimal edit: the rest of the file, comments included, is untouched. Without `--new`, the spec must already exist.
- Picking or dropping a file prints `+ await page…setInputFiles(…)` (or `dropFiles`) and stores the file in `files/` (`filesDir` in the config). A click that opened the file picker is replaced by the upload step; a cancelled picker removes it, printed as `- step N (the click that opened the file picker)`. A file over 50 MB gets a step but isn't stored: the command prints `<name> is <size>. Files over 50 MB aren't saved: add it to files/ yourself, or use a generated file.`, and at the end `Add files/<name> before running it (or use generatedFile).` When the folder is git-ignored it prints `files/ is ignored by git; CI won't have these files.`, and after the first files `Recorded files are stored in files/ and committed with your tests.` See [Files](/framework/write-tests/recorder/#files).
- A password field is recorded as `secrets.<FIELD_NAME>`, and the value never leaves the page. The command ends by telling you which `SAMURAI_SECRET_*` to set: those without a value in the environment yet (`RecordResult.unsetSecrets`).
- With `--at n` the window starts on `--url` or the base URL, **not** where steps `0…n-1` would leave it. Get the page to that state yourself before you act.
- Recording always opens a window: a person has to use it. `use.headless`, the environment's `headless` and `CI` do not apply to it, and `--headless` is refused with a usage error (exit 2). `--no-headless` is accepted and changes nothing. `recordSpec` takes a `headless` option, which exists only for tests of the recorder itself.

## `samurai generate "<goal>"`

Lets an AI agent write a test into a spec file: it drives a real browser, writes typed steps as they succeed, and ends with a normal spec for you to review. It needs `ai`, `zod` and a provider package in the project, and a key in the environment. Everything about it (models, the instructions files, limits, what it may and may not do) is on [AI agent](/framework/use-with-ai/agent/).

```sh
npx samurai generate "sign in as the owner"
npx samurai generate plans/register.plan.md
```

The goal names the new spec file (`<srcDir>/<slug-of-goal>.spec.ts`, with `-2`, `-3` added when the name is taken, so no file is ever replaced) and the test in it. A plan file from [`samurai plan`](#samurai-plan-goal) gives both the plan and the goal. The model, the secrets and the sites the agent may use come from [`ai` in the config](#ai-in-the-config). At a terminal it asks for a goal or a model that is missing.

| Option                                                     | Meaning                                                                                                                                                                          |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--file <spec>`                                            | The spec to write into. Default: a new file named after the goal                                                                                                                 |
| `--new <title>`                                            | Add a test with this title (creates the file if needed). Default, in a file that does not exist yet: the goal                                                                    |
| `--test <name\|index>`                                     | Write into this test; not needed when the file has one                                                                                                                           |
| `--at <n>` (or `--continue-at`)                            | With `--test`: replay the test's first `n` steps, then write the agent's after them (0 = at the start); see [Continuing a test](/framework/use-with-ai/agent/#continuing-a-test) |
| `--plan <plan.md>`                                         | A plan from `samurai plan`: followed, but each step is checked on the live page; the test gets a `plan` annotation naming the file                                               |
| `-u`, `--url <url>`                                        | Page to start on (default: the environment's `baseURL`)                                                                                                                          |
| `--model <provider:name>`                                  | `anthropic`, `openai` or `openai-compatible`; default `SAMURAI_AI_MODEL`, then `ai.model`                                                                                        |
| `--no-verify`                                              | Do not run the test once it is written; see [The test is run](/framework/use-with-ai/agent/#the-test-is-run)                                                                     |
| `--ask-before-send`                                        | Hold every request that sends data until you allow it; see [Asking before a form is sent](/framework/use-with-ai/agent/#asking-before-a-form-is-sent)                            |
| `--max-steps <n>`                                          | Most model calls (default 40)                                                                                                                                                    |
| `--yes-origin <origin>`                                    | A site the agent may open without asking, besides `ai.origins`. Repeatable                                                                                                       |
| `--secret <NAME>`                                          | A secret the agent may type, besides `ai.secrets`; it never sees the value. Repeatable                                                                                           |
| `--secret-site <NAME=site>`                                | A site the secret is typed on without asking, besides `ai.secretSites` (default: the environment's `baseURL`). Repeatable                                                        |
| `--secret-field <css>`                                     | A field whose value is never shown to the model. Repeatable                                                                                                                      |
| `--pictures`                                               | Let the agent look at pictures of the page; off by default, see [The tools](/framework/use-with-ai/agent/#the-tools)                                                             |
| `--env`, `--browser`, `--port`, `--headless`, `--no-input` | As for `samurai run`                                                                                                                                                             |
| `--json`                                                   | One JSON event per line (`plan`, `tool-call`, `step`, `question`, `usage`, `ended`)                                                                                              |

Keys come from `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or (for `openai-compatible`, with the endpoint in `SAMURAI_AI_BASE_URL`) `SAMURAI_AI_API_KEY`; a key is never printed. The questions the agent asks are asked in the terminal; without one, or with `--json`, a question about opening another site is refused and any other question ends the run. Exit code: 0 when the agent finished, 1 when it ended at a limit, was stopped with Ctrl+C or failed, 2 for a usage or configuration error (a missing package or key says what to install or set).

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

`secrets`, `secretSites` and `origins` are what `--secret`, `--secret-site` and `--yes-origin` allow, for every run: the AI may type these secrets (it sees only their names) and open these sites without asking. A secret is typed without asking only on its own sites: the ones `secretSites` gives it, else the environment's `baseURL`. Flags add to the lists. Review a change to it like any other code. From code, `runAgent`, `runPlan` and `serveMcp` do not read them: pass `secrets`, `secretSites` and `allowedOrigins`.

## `samurai plan "<goal>"`

Lets an AI agent explore a page and write a test plan (a Markdown file) and asks you before it sends a form: every request that is not a `GET` is held until you answer `send` (anything else declines it), and with no terminal to ask nothing is sent. Read the plan, fix it, then give it to `samurai generate <plan.md>`. The workflow, the plan file format and what the guard does and does not cover are on [AI agent](/framework/use-with-ai/agent/#planning-a-test).

```sh
npx samurai plan "register with the Pro plan" -u http://localhost:5180/forms
```

| Option                                                                                                         | Meaning                                                                       |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `--out <plan.md>`                                                                                              | The plan file to write; written after every step. Default: see below          |
| `--force`                                                                                                      | Replace `--out` when it exists (otherwise an existing file is an error)       |
| `--url`, `--model`, `--max-steps`, `--yes-origin`, `--secret`, `--secret-site`, `--secret-field`, `--pictures` | As for `samurai generate`                                                     |
| `--env`, `--browser`, `--port`, `--headless`, `--no-input`, `--json`                                           | As for `samurai generate`; `--json` events add `plan-step` and have no `step` |

Without `--out`, the plan is written to `<plansDir>/<slug-of-goal>.plan.md` (`plansDir` in [the config](/framework/reference/configuration/), default `plans`): the slug is the goal in lower-case ascii, at most 60 characters, and `-2`, `-3` are added when the name is taken, so a plan made this way never replaces another. The folder is created when it is missing and the path is printed before the run starts. An explicit `--out` wins and still refuses an existing file unless `--force` is given.

Same exit codes as `generate`: 0 when the agent finished, 1 when it ended at a limit, was stopped or failed, 2 for a usage or configuration error. The same provider notice is printed before the first model call.

## `samurai mcp`

Serves the project to an AI client (Claude Code, Claude Desktop, Cursor, ...) over the Model Context Protocol on stdin and stdout: the client lists and runs tests and explores pages in a browser the server controls, and writes the specs itself. It needs `@modelcontextprotocol/sdk` and `zod` in the project; without them it exits 2 and says what to install.

```sh
claude mcp add samurai -- npx samurai mcp
```

Set the secrets and sites it may use in [`ai` in the config](#ai-in-the-config).

Options: `--env`, `--browser`, `--headless` / `--no-headless` (default: a window, as `generate`), `--port`, `--yes-origin`, `--secret`, `--secret-site`, `--secret-field`, `--timeout`, `--expect-timeout`. It writes nothing to stdout but the protocol and runs until the client goes away (exit 0). The tools, the client set-up and the guards are on [MCP server](/framework/use-with-ai/mcp-server/).

## `samurai flow`

```sh
npx samurai flow <flow>... [options]        # run, the same as flow run
npx samurai flow list                       # the flows in ./flows, with names and node counts
npx samurai flow check [<flow>...]          # validate without running (all flows when none is given)
npx samurai flow run <flow>... [options]    # run, in the order given
npx samurai flow run --all [options]        # run every flow in ./flows, by file name
```

A flow is an id (`flows/<id>.flow.json`) or a path to a `.flow.json` file. At a terminal `samurai flow` alone asks which one to run (`--no-input`: never). A flow called `list`, `check` or `run` needs `flow run`. `list` takes `--json` (an array of `{ "id", "name", "nodes" }`, or `{ "id", "error" }` for a file that can't be read). `run` takes `--env`, `--headless`/`--no-headless`, `--timeout`, `--expect-timeout`, `--port`, `--workers`, `--retries` and `--json` like `samurai run`, plus `--allow-unsupported` (accepted, but every kind runs now, so it changes nothing). `check` takes `--env`, `--allow-unsupported` and `--json`. `run` checks first and refuses a flow with errors, then runs each flow once per browser its nodes use; every run writes `result/flows/<id>.json`. Exit code: 0 passed, 1 a node failed or the run was cancelled (`check`: errors found), 2 usage, configuration or flow-file error. See [Flows](/framework/run-tests/flows/).

## `samurai fixtures`

```sh
npx samurai fixtures                          # the project's fixtures (the same as fixtures list)
npx samurai fixtures check <name> [options]   # set one up and tear it down, and print what happened
```

`list` prints each fixture of `config.fixtures` and of the fixtures folder: its name and label, then its kind (`code` for one written in code, else the kind of its file), its scope (`auto` when every test gets it) and its declared outputs, secret ones marked. `--json` prints the array [`listFixtures`](/framework/reference/embedding/#fixtures-from-code) returns.

`check` opens a browser (the config's first, or `--browser`), sets the fixture up as a test that attaches it would get it (its dependencies first, its option values from the config and the environment), then tears it down and closes the browser. A `network` fixture opens the environment's `baseURL` after its setup, so its rules have requests to answer. It prints how setup and teardown went with their times and what each did (the requests it made, or for an `auth` or `network` fixture a few words such as `Logged in, check passed` or `2 rules applied`), the outputs (secret ones as `••••`) and a log of what the fixture did: the requests it made, the pages it opened and what an `auth` fixture reports.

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

Options: `--env`, `--browser`, `--headless` / `--no-headless` (default: no window), `--port`, `--json` (the result as one JSON object) and `--no-input`. It runs the fixture's setup and teardown for real, so data it makes is made, then removed by its teardown. A fixture the environment turns off, or one the project does not have, is refused before a browser starts. Exit code: 0 passed, 1 the setup or the teardown failed, 2 usage or configuration error.

## `samurai install`

```sh
npx samurai install            # the browsers of the config
npx samurai install chrome     # this one
```

Downloads the pinned builds of the config's [`browsers`](#samurai-run), or of the ones you name; outside a project, all of them. Run it once per machine. A build that is already there is not downloaded again.

## `samurai browsers`

Manages the pinned browser builds in the per-user cache (see [Which browser runs](/framework/run-tests/browsers/#install-the-browsers)).

```sh
npx samurai browsers                          # same as `list`
npx samurai browsers list                     # the pinned builds, and other builds in the cache
npx samurai browsers install [firefox|chrome|all]
npx samurai browsers uninstall <name> [--build <id>]
npx samurai browsers uninstall --unused
```

- `list` shows each pinned browser as installed, not installed, without a download for this computer, or using a path set by an environment variable or `samurai.config.ts`. Builds in the cache that this version does not pin come after, with their size.
- `install` downloads the pinned builds (all when no name is given) and prints the progress. A build that is already complete is not downloaded again. A failed or killed download is cleaned up, archive included.
- `uninstall <name>` removes the pinned build. `--build <id>` removes that build instead.
- `uninstall --unused` removes every build this framework version does not pin. Projects on other framework versions may still use them.

| Code | Meaning                                                                 |
| ---- | ----------------------------------------------------------------------- |
| 0    | Done                                                                    |
| 1    | Unknown browser (`Unknown browser "x". Choose firefox, chrome or all.`) |
| 2    | Usage error, such as `uninstall` without a name                         |

## `samurai init [folder]`

Creates, in the folder (default: the current one), and never overwrites a file that exists:

```sh
npx @revektory/samurai-framework init my-tests
```

At a terminal it asks for the folder and the address of the site to test, and then offers to install the packages and the browser and to run the example test.

| Option              | Meaning                                                                   |
| ------------------- | ------------------------------------------------------------------------- |
| `-u`, `--url <url>` | The address of the site to test: the `baseURL` of the `local` environment |
| `-y`, `--yes`       | Install everything and run the example, without asking                    |
| `--no-input`        | Never ask a question; only write the files                                |

| File                                 | Content                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `package.json`                       | ES module project, `npm test` runs `samurai run`, depends on the framework, `tsx` and what the MCP server needs |
| `samurai.config.ts`                  | `srcDir: "./tests"`, one `local` environment                                                                    |
| `tests/example.spec.ts`              | A first test                                                                                                    |
| `.env.example`                       | Where secrets go                                                                                                |
| `.gitignore`                         | `node_modules`, `result`, `logs`, `browsers`, `.env.*`                                                          |
| `AGENTS.md`                          | What a coding agent has to know about the project; add your own notes to it                                     |
| `.mcp.json`                          | Connects Claude Code to the [MCP server](/framework/use-with-ai/mcp-server/)                                    |
| `.claude/skills/`, `.agents/skills/` | The `samurai-tests` [skill](/framework/use-with-ai/mcp-server/#the-skill)                                       |

Without a person to ask, it only writes the files and prints what to run next. In a folder that has a `package.json` already, that includes adding the framework, `tsx` and what the MCP server needs to it. It uses the package manager it was started with (npm, pnpm, yarn or bun).

## `samurai migrate [folder]`

Up to 0.22 the framework was published as `@itmetsam/samurai-framework`; from 0.23.0 it is `@revektory/samurai-framework`. This command moves a project (default: the current folder) to the new name:

- in `package.json`, the dependency on `@itmetsam/samurai-framework` becomes `@revektory/samurai-framework` at this version's range;
- in every `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, `.mts` and `.cts` file, imports of `@itmetsam/samurai-framework` (with or without a subpath) import `@revektory/samurai-framework`. `node_modules` and `.git` are left alone, and so are `result`, `logs`, `browsers` and `dist` in the project folder itself.

Only those strings change; every other byte of the files stays. It prints the files it changed. Then install the dependencies again (`npm install`). A project that still has the old version installed has no `migrate` command yet, so run the new one once with `npx -p @revektory/samurai-framework samurai migrate`.

## Logging

Framework logging on the console is quiet in the command (warnings and errors, on stderr). Everything is still written to `logs/combined.log` in the project folder. For the full console output set `SAMURAI_LOG_LEVEL=debug`. The same variable works when you use the framework from code.

## Other

`samurai --help` prints the commands, `samurai <command> --help` a command's options and `samurai --version` the version.
