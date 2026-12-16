---
title: "What's new"
description: "What each release added"
---

What each release added. A release that changes something you have to act on is also in [Upgrade notes](/framework/releases/upgrade-notes/). Every change is in the [changelog](https://github.com/degrootsam/samurai-framework/blob/main/CHANGELOG.md).

## Next

- **Pick the login check while recording:** `recordSpec` takes `loginCheck: { fixtureLabel }`, and the toolbar then offers Pick login check: the element picked gets a Visible check in the test and is reported to `onLoginCheck` with its locator as code. An auth fixture's `check: { locator }` now also takes locator code (`getByRole("button", { name: "Log out" })`) besides a css or xpath selector. See [Embedding](/framework/reference/embedding/).
- **Replay a HAR file:** a `network` fixture file can answer the page's requests from a HAR file (`options.har`, with `notFound: "abort"` or `"continue"` for requests not in it) instead of rules, and a check of it counts the requests answered from the file and the ones not in it (`har` on the result). See [Fixtures made in the app](/framework/write-tests/fixtures/#fixtures-made-in-the-app).
- **Fix:** the step codec reads `test.describe(...)`, `describe.serial(...)` and `describe.parallel(...)` blocks, so the app shows the tests in them with their full names and can edit them.
- **Check a fixture:** `samurai fixtures check <name>` (and `checkFixture` from `/runner`) sets one fixture up and tears it down on its own, and reports both phases with a summary of what each did (`POST /orders`, `Logged in, check passed`, `2 rules applied`), its outputs and a log of the requests it made and the pages it opened; a `network` fixture also counts what its rules did. `samurai fixtures` lists the fixtures. See [Check a fixture](/framework/write-tests/fixtures/#check-a-fixture).
- **What uses a fixture, rename and remove:** `fixtureUses` (from `/runner`) tells which tests, groups and flows use each fixture, read without importing the specs. `renameFixture` and `removeFixture` (from `/steps`) rename a fixture or take it out of a spec file. See [Embedding](/framework/reference/embedding/#fixtures-from-code).
- **Record with fixtures:** `recordSpec` takes `use` (the fixtures to attach, written into the new test), sets them up before the recording starts, reports each setup and teardown with `onFixture`, and can leave one out with `without`. `restart(use)` (in `onStarted`) changes them mid-recording and keeps the steps. A test's `use.fixtures` and its fixtures' option values (`use.orderOptions`) are read and written by the step codec (`applyEdit` op `use`). See [Embedding](/framework/reference/embedding/).
- **Fixture outputs in steps:** a test reads its fixtures' outputs in steps (``page.goto(`/orders/${order.id}`)``, `fill(order.id)`, `toHaveText(order.id)`); the step codec reads and writes them as references, and the recorder writes a typed value, a URL or a checked text that equals an output as the output. A test's own `use` option now types `fixtures` and option fixtures (`orderOptions`), and `listFixtures` names each fixture's secret outputs (`secretOutputs`). The AI agent continuing a test is told which fixtures were set up, with their non-secret output values. See [Use a fixture's outputs in steps](/framework/write-tests/fixtures/#use-a-fixtures-outputs-in-steps).
- **Fixtures made in the app:** `fixtures/<name>.fixture.json` files join the fixtures of `config.fixtures`, with values and an on/off switch per environment. The first kind is `network` (mock, block or slow down requests). See [Fixtures made in the app](/framework/write-tests/fixtures/#fixtures-made-in-the-app).
- **Tests that must not start:** `runFlowInProject` takes `notStarted`, tests by id with a message; their nodes fail with that message without starting, and the flow stops there as after any failed node. See [Tests that must not start](/framework/run-tests/flows/#tests-that-must-not-start).
- **Logged-in fixtures:** an `auth` fixture file runs a login test of your project once, keeps the session and starts the tests that use it logged in, logging in again when the session is old or stops working. See [Fixtures made in the app](/framework/write-tests/fixtures/#fixtures-made-in-the-app).
- **Save a session:** `context.storageState()` gives a context's cookies and local storage in the shape `use.storageState` takes. See [Pages](/framework/write-tests/pages/).
- **Fixtures reach every test:** a fixture of the project that a group, an environment or the config attaches is set up for tests written with the plain `test` too, and they can destructure it by name.

## 0.24

- **AI agent:** a person can drive the agent's headless browser through the streamed page: `session.input()` sends their clicks, keys and pasted text, tabs the page opens follow, and a file chooser is told as an event. See [Driving the streamed page](/framework/use-with-ai/agent/#driving-the-streamed-page).
- **DOM snapshots:** a failed test keeps its page as one static HTML file, with secrets masked, so you can see what the page looked like without a browser. On by default; `domSnapshot: "off"` turns it off, and `"retain-on-failure"` or `"each-step"` also keep one after every step. See [DOM snapshots](/framework/run-tests/reports/#dom-snapshots).
- **What the failing step found:** a DOM snapshot keeps the document of a same-origin iframe, marks the element the failing step acted on (`target`, with its box and its `data-testid`), and with `retain-on-failure` or `each-step` names the page as the failing step found it (`"when": "before"`). See [DOM snapshots](/framework/run-tests/reports/#dom-snapshots).
- **Every step in the result:** a test's result lists each step of its spec with its status and time (`stepResults`), and a run reports each step a test gets to (`test-step`). See [Steps of a test](/framework/run-tests/reports/#steps-of-a-test).
- **Quarantine:** list a test that fails now and then in `samurai.quarantine.json`; it still runs, and its failure does not fail the run. See [Quarantine](/framework/run-tests/parallel/#quarantine).
- **What explaining a failure used:** `explainFailure` returns `inputTokens`, `outputTokens` and, when the provider reports it, `cachedInputTokens` next to `tokens`, so a caller can price the call. See [Why a test failed](/framework/use-with-ai/agent/#why-a-test-failed).
- **A step for some browsers:** `if (browserName === "chrome") { … }` around one step is read by the step editor as that step, set to run in Chrome only, and the report lists it as skipped in the other browsers. See [Fixtures](/framework/write-tests/fixtures/#fixtures).

## 0.23

- The package is now `@revektory/samurai-framework`, and `samurai migrate` moves a project to the new name.
- **Shorter commands:** `samurai run login`, `samurai record login "signs in"` and `samurai generate "sign in"` say enough, and a command asks for what you leave out. `samurai install` downloads your browsers. Everything that worked before still works. See [Command line](/framework/reference/cli/).
- **AI:** name the secrets and sites the AI commands may use once, in [`ai` in the config](/framework/reference/cli/#ai-in-the-config).

## 0.22

- **AI:** the [MCP server](/framework/use-with-ai/mcp-server/) lets your assistant explore a site, write tests and run them. The [AI agent](/framework/use-with-ai/agent/) writes a test from a goal.
- **Recorder:** it writes `check`, `uncheck` and `selectOption` for checkboxes, radios and selects.

## 0.21

- **Inputs and outputs:** a test can take values and pass them on to later tests in a [flow](/framework/run-tests/flows/).
- **Flows** run once per browser.
- **Finding elements:** `nth`, `first`, `last`, `filter`, `and` and `or`, CSS in `locator()`, and strict selectors. See [Find elements](/framework/write-tests/find/).

## 0.19

- **Checks:** `toBeHidden`, `toBeEnabled`, `toBeChecked`, `toHaveClass`, `toHaveCSS`, and `expect(page)` with `toHaveURL` and `toHaveTitle`.

## 0.15

- **Retries:** a failing test can be [run again](/framework/run-tests/parallel/#retries).

## 0.14

- **Hooks:** `beforeEach`, `afterEach`, `beforeAll` and `afterAll`. See [Fixtures and hooks](/framework/write-tests/fixtures/#hooks).

## 0.13

- `test.skip`, `test.fixme` and `test.only`.

## 0.12

- **Parallel runs:** tests [run side by side](/framework/run-tests/parallel/).

## 0.10

- **Several browsers:** tests can run in Firefox and Chrome.
