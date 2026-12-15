---
title: "Upgrade notes"
description: "What to change in your project when you update"
---

Updating a project? Read the notes from your version up to the newest. A version that is not here needs no changes.

## To the next version

A fixture that `use.fixtures` attaches (in the config, an environment or a group) is now set up for every test the layer covers, also those written with the plain `test`, which it skipped before. If a group attaches a fixture that its plain-`test` tests should not get, remove it there with `fixtures: { name: false }` in `test.use()`. A JSON file named `*.fixture.json` in the project's `fixtures` folder is now read as a fixture: rename one that is not, or set `fixturesDir`.

## To 0.24.0

Secrets typed for an AI go only where secrets go. With `samurai mcp`, `use_secret` refuses a field that is not a password, one-time-code or card field: start the server with `--secret-field <css>` for each other field that takes one (an API key, a user name kept as a secret). With `samurai generate` and in the app the person is asked instead, once for each field (see [AI agent](/framework/use-with-ai/agent/#safety-rules)).

## To 0.23.0

The package has a new name: `@revektory/samurai-framework` (it was `@itmetsam/samurai-framework`). The old name gets no new versions. Move a project with `npx -p @revektory/samurai-framework samurai migrate` in its folder, then install the dependencies again (see [Command line](/framework/reference/cli/#samurai-migrate-folder)). Embedders import the new name too; nothing else in the API changed.

## To 0.21.0

New: [test inputs and outputs](/framework/write-tests/organise/#inputs-and-outputs), wired between tests in [flows](/framework/run-tests/flows/#inputs-and-outputs) (capability `testInputsOutputs`). A project that only writes and runs tests has nothing to change. Flows now run [once per browser](/framework/run-tests/flows/#browsers) (capability `flowPerBrowser`, `flowsApi` 3), which changes the flow API for embedders:

- **Flow events.** Every `FlowEvent` has `browser`; `flow-start` and `flow-end` come once per browser run. A new last event, `flow-done` (`{ type, status, runs }`, no `browser`), ends the run. Key node rows by browser and node id, and wait for `flow-done`, not `flow-end`.
- **`runFlowInProject`** resolves to `FlowRunResult` (`{ status, runs: { browser, summary }[] }`) instead of a `FlowSummary`: read `runs[i].summary`.
- **Node folders.** `nodeFolder(nodeId, browser)` returns `<browser>/nodes/<id>` (was `nodeFolder(nodeId)`, `nodes/<id>`). Screenshot paths in a node's events and results are relative to `outputDir`, not to the node's folder: join `outputDir` and the path. Capabilities `nodeFolder: 2` and `flowNodeFolders: 2`.
- **The flow report** (`result/flows/<id>.json`) has `runs[]`; the top-level `nodes`, `vars` and `error` moved into `runs[].summary`. `FlowReportBuilder.finish` takes a `FlowRunResult`.
- **`runFlow`** (the walker) needs `browser` and walks once. Its `runTests` callback gets one `browser` (and `inputs`) instead of a `browsers` list. For custom handlers: `HandlerRun` has `browser`, and `run.runTests(nodeId, tests, onEvent, inputs?)` takes the inputs as its 4th argument instead of `browsers`.
- **Hand-typed node outputs are gone.** `FlowNodeModel.outputs` and `FlowNodeOutput` are removed; an old file's `outputs` is dropped on read. The node-definition flag `outputs` is removed too: stop showing an outputs editor for it.
- **Options objects.** `scopeAt(flow, nodeId, environment, { nodes, facts })` and `expressionProblems(flow, environment, { nodes, facts })`: pass `{ nodes }` where you passed `nodes`.
- **The codec.** `ParsedTest` has `titleEnd` and `options` (offsets of the title's end and the options object), plus `inputs` and `outputs`; `unparsed` has a new reason, `"dynamic-options"`. An editor that builds `ParsedTest` objects or switches on the reason must handle them.
- **Messages.** An un-awaited page assertion reads `expect(page).toHaveURL() was not awaited` (was `expect(locator)…`). The toolbar refuses a reserved input or output name with `name: "status" is reserved`, not `name: use letters, digits and _`.

Escape hatch for the longer run time: `runFlowInProject({ browsers: ["firefox"] })` runs a flow in one browser.

## To 0.20.0

Additions; nothing to change.

- `@revektory/samurai-framework/flows/run` exports `nodeFolder(nodeId)`, the folder of a flow node's screenshots relative to `runFlowInProject`'s `outputDir` (see [Embedding in your own app](/framework/reference/embedding/)). Capability `nodeFolder`.

## To 0.19.0

Additions; nothing to change.

- New matchers: `toBeHidden`, `toBeEnabled`, `toBeChecked`, `toHaveClass`, `toHaveCSS` on elements, and `expect(page)` with `toHaveURL` and `toHaveTitle` (see [Check results](/framework/write-tests/check/)). Replace `expect(await page.url())` with `await expect(page).toHaveURL(...)` to get retries.
- The codec reads and writes them; page assertions are a new step kind, `expectPage`. An editor built on the codec must render the new `Expectation` members and `expectPage` (see [the codec](/framework/reference/embedding/#the-codec)). Capabilities `assertionMatchers: 2` and `pageAssertions`.
- The recorder toolbar offers them in the Assert panel and a new Page panel (see [Page](/framework/write-tests/recorder/#page)).

## To 0.18.0

- `runFlowInProject({ outputDir })` now puts each node's screenshots in `<outputDir>/nodes/<node id>/`, and their paths in the node's results are relative to that folder (in 0.17.0 they all went to `outputDir` itself). Capability `flowNodeFolders`. `runTests({ outputDir })` is unchanged.
- For code that calls `runFlow` directly: its `runTests` callback gets `nodeId`, and a handler's `run.runTests` takes the node id as its first argument.

## To 0.17.0

Only additions; nothing to change.

- `loadConfig({ written: true })` returns the config as written next to the resolved one, and does not throw for an invalid config in that mode (see [Capabilities and the resolved config](/framework/reference/embedding/#capabilities-and-the-resolved-config)). Capability `writtenConfig`.
- `outputDir` on `runTests` and `runFlowInProject`: a folder per run for `report.json` and the named screenshots. Capability `outputDir`.

## To 0.16.0

New, and nothing to change for a project that only writes and runs tests:

- `@revektory/samurai-framework/capabilities` and `loadConfig` from `@revektory/samurai-framework/project` (see [Capabilities and the resolved config](/framework/reference/embedding/#capabilities-and-the-resolved-config)).
- `listTests` gives each test an `id` and a `relativeFile`.
- The codec gives whole-test ranges, `removable`, the `remove-test` edit and `parseSpecFile` (see [the codec](/framework/reference/embedding/#the-codec)). **Changed:** the tests inside a `describe` whose title is built in code (or whose function isn't written in place) are no longer returned by `parseSpec`; they are reported in `parseSpecFile`'s `unparsed` instead.
- `recordSpec` calls `onStatus` once at the start, right after `onStarted`. An embedder that counted on no call at the start sees one `{ state: "recording", toolbar: true }` first.

## To 0.15.2

`test.skip`, `test.fixme`, `describe.skip` and `describe.fixme` take an optional `{ reason }` before the body (see [Organise tests](/framework/write-tests/organise/#skipping-focusing-and-fixing-later)). Nothing changes for a project that does not use it. A skipped result already had an optional `reason`; it is now also set from `{ reason }`. `listTests` and `samurai list --json` get an optional `reason`, and `parseSpec` an optional `reason` on a test. `test.skip("title", { reason })` without a body now throws instead of registering a test that cannot run.

## To 0.15.1

`parseSpec` now also returns the tests written as `test.skip(...)`, `test.fixme(...)` and `test.only(...)`, with a `modifier` field (see [the codec](/framework/reference/embedding/#the-codec)). In a file that has such tests, the index of the tests after them moves up. That index is what `applyEdit` takes as `test` and what `samurai record --test <index>` means, so an editor that stored indexes should look tests up again, or address them by name. Editing a test leaves its `test.skip(` line as it is.

## To 0.15

`retries` is new (config, `--retries`, `SAMURAI_RETRIES`; see [Retries](/framework/run-tests/parallel/#retries)), and it defaults to 0: a project that does not set it behaves as before, with the same results, events and report. With `retries` above 0 and a test that fails:

- A result can carry three new fields: `retry` (the attempt it is from, counting from 1), `flaky: true` (a pass after a failure) and `previousAttempts` (the errors of the earlier attempts). They are absent for a test that was not run again.
- `test-start` is emitted once **per attempt** for that test (`retry: n` from the second), and `test-end` once. Code that counts `test-start` events against `test-end` events, or takes a second `test-start` for a new test, has to key by test (`file`, `name`, `browser`).
- A test that passes on a retry is a pass, so the run `status` stays `"success"`; look at `flaky` to find such tests.
- Screenshots of an attempt after the first are in a `retry-<n>` folder inside the test's screenshot folder.

## To 0.14

`beforeEach`, `afterEach`, `beforeAll` and `afterAll` are new (see [Hooks](/framework/write-tests/fixtures/#hooks)). A project that does not use them behaves as before: the results, events and report are the same. A spec that already defined helpers of its own with these names is unaffected, unless it imports the same names from the package. A run now waits for its workers to run their `afterAll` hooks before it ends.

## To 0.13

Tests can be marked `test.skip`, `test.fixme` or `test.only` (see [Organise tests](/framework/write-tests/organise/#skipping-focusing-and-fixing-later)), and that changes a few things for code that reads results:

- A finished test can now have the status `"skipped"` (with `annotation`, optional `reason`, `duration` 0), in `result/report.json` and in events. Code that switches on `status` must handle it. The run `status` stays `"success"` when no test failed, and the exit code stays 0.
- [`forbidOnly`](/framework/run-tests/ci/#forbidonly) is on by default when `CI` is set, so a committed `.only` stops a CI run (exit code 2) instead of quietly shrinking it. Set `forbidOnly: false` to allow it.
- `samurai list --json` has a `modifier` field on tests that have one.
- The step codec reads tests inside `describe.skip`, `describe.fixme` and `describe.only`. Up to 0.15.0 it did not read the calls `test.skip(...)`, `test.fixme(...)` and `test.only(...)`; from 0.15.1 it does (see above).

## To 0.12

Tests now run at the same time: the default for [`workers`](/framework/run-tests/parallel/#workers) is half the CPUs, where 0.11 ran one test at a time. A suite whose tests share an account, a cart or other data may start to fail; set `workers: 1` in `samurai.config.ts`, pass `--workers 1`, or set `SAMURAI_WORKERS=1` to get the old behaviour back, and give the tests their own data from there (the `workerIndex` fixture tells each test which worker it runs in). A group can keep just its own tests apart with `workers: 1`. `TestResult` has a new `worker` field, and the `run-start` event a `workers` field when the run uses more than one. A run that gets its config as an object (`runTests({ config })`, `runFlowInProject({ config })`) cannot be sent to a worker and stays on one worker; embedding apps should pass `workers: 1` explicitly if they relied on one test at a time. A flow's Parallel node now really runs its branches at the same time, with its own copy of the variables in each branch (see [Flows](/framework/run-tests/flows/#parallel)).

## To 0.11

Embedding apps: `LAUNCHABLE` and `BrowserStatus.launchable` (from `@revektory/samurai-framework/browsers`) are gone. They were always true for both managed browsers; both can be launched, so the list of managed browsers (`MANAGED_BROWSERS`) is the list you can launch. `page.captureScreenshot()` (a method that did nothing) was removed in 0.10.x; use `page.screenshot()`. Messages thrown by `Page`, `Locator` and the other public classes now read `name(): what is wrong`; code that matches on message text should match the new text.

## To 0.10

0.10 runs tests in one or more browsers. In `samurai.config.ts`, replace `browser: "x"` with `browsers: ["x"]`; the old key is an error (`"browser" was replaced by "browsers": use browsers: ["x"]`), not ignored. Groups can have their own `browsers`. Named screenshots now live in a folder per browser, `result/screenshots/<browser>/…`, also for a run with one browser, so the `path` in a report changes. Every result in `result/report.json` and every `test-start` / `test-end` event gains `browser`, the summary gains `browsers`, and `run-start` gains `browsers` (its `total` counts tests in every browser). The Electron app (a separate repository) has to write `browsers` in the projects it creates and read `browser` from results and events.

## To 0.7

0.7 adds the [recorder toolbar](/framework/write-tests/recorder/#the-toolbar), the `waitForTimeout` and `screenshot` steps, `page.waitForTimeout` and `page.screenshot({ name })`. Specs written by 0.6 still parse; 0.6 reads the new steps as custom code. Nothing needs to change in a project.

## To 0.6

Before 0.6 the framework used the Firefox installed on the computer. Now it does not. Run `samurai browsers install firefox` once per machine, or set `SAMURAI_FIREFOX_PATH` to the Firefox you want to keep using. The project's Firefox profile keeps working even when a newer system Firefox opened it before: the framework lets Firefox open a profile from a newer version.

For CI, see [In CI](/framework/run-tests/ci/).
