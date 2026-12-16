---
title: "Embedding in your own app"
description: "The TypeScript API for your own program: run tests, follow events, and read and edit specs as steps"
---

Use the framework from your own program, such as a script, a CI tool or an editor.

## Install

```sh
npm install @revektory/samurai-framework
```

The package is ESM only. Run it in a process of its own: it keeps process-wide state, and specs and the config need a TypeScript loader.

## Entry points

| Import                                      | Gives you                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@revektory/samurai-framework`              | What specs and the config import: `test`, `describe`, `expect`, `defineConfig`, `defineStep`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@revektory/samurai-framework/runner`       | `runTests` (also `inputs`), `listTests` (each test with its `id`, `inputs` and `outputs`), `listGroups`, `listFixtures`, `checkFixture`, `fixtureUses` and the `RunEvent` / `RunnerOptions` types                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `@revektory/samurai-framework/steps`        | The step codec: `parseSpec`, `parseSpecFile` (also the tests it cannot read), `applyEdit` (also `remove-test`), `renameFixture`, `removeFixture`, `stepToSource`, `locatorFromSpec`, step types                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `@revektory/samurai-framework/agent`        | `runAgent` (the AI agent: a model object in, a session out; needs the optional peers `ai` and `zod`), `explainFailure`, `modelFromSpec`, `defaultModelSpec`, `assertModelObject`, `resolveLimits`, `DEFAULT_LIMITS` and the types `AgentOptions`, `AgentSession`, `AgentEvent`, `AgentResult`. See [AI agent](/framework/use-with-ai/agent/)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@revektory/samurai-framework/recorder`     | `Recorder`, `recordSpec` (records into a spec file and shows the toolbar, what `samurai record` uses; `onStatus`, `RecordResult.secrets`), `applyRecorderEvent`, `RecorderEvent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `@revektory/samurai-framework/project`      | `loadConfig({ projectDir, env })`, the config as a run uses it (0.16.0; see below). Writing to a project: `addVariable(projectDir, environment, name, value)` (into `environments.<env>.variables` of `samurai.config.ts`), `setSecret(projectDir, environment, name, value)` (into `.env.<env>`), `isGitIgnored`, `editConfig` and `hasConfigPath` (minimal edits to the config), `ConfigEditError`, `ExistsError`, the `VARIABLE_NAME` and `SECRET_NAME` patterns                                                                                                                                                                                                                                                                                                                                                                                      |
| `@revektory/samurai-framework/browser`      | `Browser` (launch Firefox), `BrowserContext`, `Page`, `findBrowser` (deprecated: it finds the browser installed on the computer, which launches no longer use)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `@revektory/samurai-framework/browsers`     | The browser store: `browserStatus({ projectDir })` (status of each pinned browser: `installed`, `missing` or `unavailable`, with any path set on purpose; a config that can't be read gives no config paths), `installBrowser(name, { onProgress })` (downloads the pinned build, `onProgress(done, total)` in bytes; returns the executable), `uninstallBrowser(name, buildId?)`, `listInstalled()` (every build in the cache, with `pinned` and `sizeBytes`), `resolveExecutable(name, { browserPaths, projectDir })` (the path a launch uses; never downloads), `BrowserNotInstalledError`, `PINNED`, `browsersCacheDir()`                                                                                                                                                                                                                            |
| `@revektory/samurai-framework/flows`        | The pure flow model, browser-safe (no Node APIs): `FlowFile`, `readFlowFile`, node keys, graph helpers, the expression language (`parseExpression`, `checkExpression`, `evaluateText`, `scopeAt`), `checkFlow` (options `tests`, `groups`, `environment`, `handled`, `unsupported` and `titles`, a function that names a node in messages; `undefined` falls back to title, key, label; `handled` and `unsupported` only matter for a kind with a definition but no handler; `nodes`, the definitions of step kinds, e.g. a project's `projectSteps().nodes`), `CLOSED_KINDS` (start, end, test, group, condition, parallel: the kinds that are not steps), `FLOWS_API`, and from 0.21.0 the input wiring: `FlowFacts`, `flowFactsFrom`, `wiringAt`, `alwaysBefore`, `declaredInputs`, `declaredOutputs` (see [Wiring flow inputs](#wiring-flow-inputs)) |
| `@revektory/samurai-framework/flows/steps`  | Steps (Node): `defineStep` (see [Flow steps](/framework/reference/flow-steps/)), `STEPS` (the built-in steps: Wait, Set variable, HTTP request), `listSteps(options)` (the project's catalog: built-ins then its config's steps; `projectDir` defaults to the working directory), `stepHandler`, `validateSteps(flow, options)` (async; `tests`, `groups`, `projectDir`, `config`), `stepSet`, `projectSteps`, `checkStep`, `BUILTIN_STEPS`                                                                                                                                                                                                                                                                                                                                                                                                              |
| `@revektory/samurai-framework/flows/run`    | Running flows (Node): `runFlowInProject` (checks, then walks a flow of a project; `FlowCheckError` when it can't run), `checkFlowInProject` (the check alone, with the project's real tests, groups and environment), `FlowReportBuilder` / `writeFlowReport` (the `result/flows/<id>.json` report), `projectSteps`, `runFlow` (the walker over tests you resolved yourself; options `handlers` and `nodes` too), `listFlows` / `readFlow` / `readFlows` / `readFlowPath` / `flowsDir` (`<project>/flows/*.flow.json`), `chooseEnvironment` (the environment a flow runs in), `nodeFolder` (a node's folder under `outputDir`), `HANDLERS`, and the `FlowEvent` / `FlowRunResult` / `FlowBrowserRun` / `FlowSummary` / `NodeResult` types                                                                                                                |
| `@revektory/samurai-framework/init`         | `initProject(folder)` (what `samurai init` uses: writes the config, an example test and the rest of a new project, never overwriting) and `scaffold(name)` (the files as a path-to-content map)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `@revektory/samurai-framework/migrate`      | `migrateProject(folder)` (what `samurai migrate` uses: moves a project to the framework's new npm name) and `filesToMigrate(folder)` (the files it would change); both return paths relative to the folder                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `@revektory/samurai-framework/capabilities` | `CAPABILITIES`: what this version can do, as flags (0.16.0). Imports nothing, so it is cheap to read from a project's own copy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Types ship with the package. Nothing else is importable: internals may move.

## Running tests from code

```ts
import { runTests } from "@revektory/samurai-framework/runner";

const controller = new AbortController();
const summary = await runTests({
  projectDir: "/work/shop", // samurai.config.ts, .env.<env>, specs and result/ live here
  environment: "staging",
  headless: true,
  port: 9300, // browser debugging port; use a different one per concurrent browser
  testNames: ["Checkout > applies a coupon"], // or grep: "coupon", or files: ["specs/checkout.spec.ts"]
  signal: controller.signal,
  onEvent: (event) => {
    // { type: "run-start", environment, total, browsers }   total = tests x browsers
    // { type: "test-start", name, file, browser, retry? }   once per attempt when tests are run again, see Retries below
    // { type: "test-end", name, file, browser, result }   result: status "success" | "failed" | "skipped", plus the error or the skip reason
    // { type: "run-end", summary }
  },
});
console.log(summary.status); // "success" when no test failed (skipped ones do not count), else "failed"; the same object is written to result/report.json
```

All options (besides the ones above): `inputs` (values for the inputs the tests declare, by name, from 0.21.0: each test reads the names it declares from here, and its own default for a name missing here; see [Inputs and outputs](/framework/write-tests/organise/#inputs-and-outputs)), `workers` (a number from 1 or a percentage like `"50%"`, as `--workers`; by default the config's `workers`, else half the CPUs, see below), `config` (use this object instead of reading `samurai.config.ts`), `dataDir`, `timeout`, `expectTimeout`, `outputDir` (a folder for this run's `report.json` and named screenshots instead of `<project>/result`, relative to the project; screenshot paths in the results are relative to it; from 0.17.0), `reportPath` (a path, or `false` for no report; beats `outputDir` for the report), `grep` (string or RegExp), `group` (only the tests of that entry of the config's `groups`; an unknown name throws `Unknown group "x". Groups: a, b.`).

`listGroups(options)` imports the specs without running them and returns `{ name, kind: "picked" | "pattern", pattern?, testIds, missing }[]` for every configured group. `testIds` are `<file relative to srcDir>::<full name>`; `missing` lists picked tests (`{ file, title }`) that no longer exist.

Things to know:

- **Result statuses.** A finished test is `"success"`, `"failed"` or `"skipped"`. A skipped result has `annotation` (`"skip"` or `"fixme"`), an optional `reason` and `duration` 0, and emits `test-start` and `test-end` back to back. Code that switches on `status` must handle `"skipped"`, and treat a status it does not know as neutral rather than throwing. See [Skipped tests](/framework/run-tests/reports/#skipped-tests).
- **`test.only` and `forbidOnly`.** With [`forbidOnly`](/framework/run-tests/ci/#forbidonly) on (the default when `CI` is set in the process environment), `runTests` rejects before starting when a spec has a `.only`; the message lists every focused test. Show it as a run error, not as a failed test. Do not set `CI` in the environment of an app for local runs unless you want that. Otherwise the focused tests run and the others are not reported.
- **`listTests`** returns `{ id, name, file, relativeFile, modifier?, reason?, inputs?, outputs?, annotations? }[]`. `relativeFile` is the spec path relative to `srcDir` with `/` separators, and `id` is `<relativeFile>::<full name>`: the same string `listGroups` puts in a group's `testIds` (0.16.0). `file` is absolute; `modifier` is `"skip"`, `"fixme"` or `"only"` (a `describe` around the test counts), absent for a plain test. `reason` is the `{ reason }` of the skip or fixme that applies. From 0.21.0 `inputs` (`{ name, default }[]`, in declaration order) and `outputs` (names) are the test's declared [inputs and outputs](/framework/write-tests/organise/#inputs-and-outputs), each absent when it declares none. `annotations` (`{ type, description? }[]`, the test's `annotations` option, such as `{ type: "plan", description: "plans/x.plan.md" }`) is absent when it declares none. A result's `inputs` and `outputs` hold the values the attempt read and saved. It never applies `only` or `forbidOnly`: it lists every test.

- **The project config is TypeScript too.** `listSteps`, `validateSteps`, `checkFlowInProject` and `runFlowInProject` import the project's `samurai.config.ts` (and the project steps it lists), so the calling process needs the TypeScript loader for these as well. A long-lived process keeps the config as first imported (ES-module cache): start a fresh process to see edits.
- **Specs are TypeScript.** The process that calls `runTests` must be able to import `.ts` files (`tsx` is an optional peer dependency of the package: install it in the app): run it under `tsx` (`node --import tsx ...`), or use a process whose Node strips types. The Electron main process can't, so run the framework in a child process and talk to it with messages (below).
- **Specs are ES modules.** The project needs `"type": "module"` in its `package.json`; otherwise `runTests` refuses with a message saying so. A CommonJS spec would get second copies of the framework's classes, and `expect(locator)` would stop recognising locators.
- **One run at a time per process.** Config, secrets and the test registry are process-wide; a second concurrent call throws. Tests of one run can run in parallel, see the next item.
- **Hooks.** A failing `beforeEach`, `afterEach` or `beforeAll` is an ordinary failed result of its test (`beforeEach hook failed: <message>`). `runTests` resolves after the workers have run their `afterAll` hooks: `WorkerPool.dispose()` asks an idle worker to exit and waits for it (up to `shutdownMs`, a minute by default) before it kills it.
- **Workers.** A run with a config read from `projectDir`, with more than one test and more than one worker, runs its tests in child processes of the calling process, up to `workers` at a time (default: half the CPUs, the `workers` option beats `SAMURAI_WORKERS`, which `runTests` reads from the calling process's environment, and that beats the config). Each worker takes `port` plus its index as its browser port, so leave room above `port`. `onEvent` gets the events as tests end, in completion order; the summary lists the tests in test order, each result with its `worker`. Pass `workers: 1` to keep the old behaviour of one test at a time in the calling process. A run with `config` given as an object stays on one worker (a worker reads `samurai.config.ts` from the folder), with a warning when `workers` was asked for. Before 0.12 the default was one test at a time: an app that relied on that, or that shares data between tests, should pass `workers: 1`.
- **Retries.** `retries` (a whole number from 0, or its text, as `--retries`; when absent `runTests` takes `SAMURAI_RETRIES` from the calling process's environment, then the config's `retries`, then 0) runs a failing test again with a fresh browser. `runFlowInProject` takes `retries` and `retriesEnv` (the value of `SAMURAI_RETRIES`) with the same rules and applies them to the tests of every node. A retried test is still **one result**, the last attempt's, with `retry` (counting from 1), `flaky: true` for a pass after a failure and `previousAttempts` (the earlier errors), all absent for a test that was not run again. The events are the part to get right: `test-start` is emitted **once per attempt** (`retry: n` from the second), `test-end` **once**. Do not assume one start per end, and do not take a repeated `test-start` for a new test: key a row by `file`, `name` and `browser`, put it back to running on a repeated start, and count progress with `test-end` against `run-start.total`. A flaky test is a pass (the summary `status` stays `"success"`). An aborted run is never retried. The worker protocol's `WorkerInit.retries` is internal.
- **Quarantine.** `runTests` reads the project's `samurai.quarantine.json` ([Quarantine](/framework/run-tests/parallel/#quarantine)): a failed result of a test listed there has `quarantined: true` and does not make the summary `status` `"failed"`. `quarantine: false` ignores the file, as `--no-quarantine` does.
- **Groups.** `group` is a group name or a list of names. A test that is in two selected groups runs once per group, so a row is keyed by `file`, `name`, `browser` **and `group`** (every result and `test-start` / `test-end` event of a group run has a `group`; it is absent when no group was selected). `run-start.browsers` lists the union of the browsers of the selected groups, and a group only runs in its own.
- **Shards and serial blocks.** `shard: { current, total }` runs one slice of the selected tests (whole files and serial blocks; see [Sharding](/framework/run-tests/parallel/#sharding)); the summary and the `run-start` event carry `shard`, and a shard without tests succeeds with an empty `tests` list. A test of a [serial block](/framework/write-tests/organise/#serial-mode) whose earlier test failed is a `skipped` result with `annotation: "skip"` and the `reason` `serial: an earlier test failed`. With `retries`, the tests of a serial block are reported once the block's last attempt is known. `loadConfig` returns the config's `fullyParallel` when it is set.
- **Flows.** From 0.21.0 a flow runs [once per browser](/framework/run-tests/flows/#browsers). `runFlowInProject` resolves to a `FlowRunResult`, `{ status: "passed" | "failed" | "cancelled", runs: { browser, summary: FlowSummary }[] }`, one entry per browser run in the order they ran. `browsers` limits the runs to those browsers (in the flow's order; a browser no node uses is ignored, and a list that leaves none throws `runFlowInProject(): this flow runs in none of <list>` before anything starts). Every `FlowEvent` has the `browser` of its run, `flow-start` and `flow-end` come once per browser, and the last event is `{ type: "flow-done", status, runs }`, without a `browser`. The report file has the same `runs` (see [The report](/framework/run-tests/flows/#the-report)), and `FlowReportBuilder.finish` takes the `FlowRunResult`. A node's result has `inputs` and `outputs` (see [Inputs and outputs](/framework/run-tests/flows/#inputs-and-outputs)). `notStarted` (next release) keeps tests from starting, by test id (`<file relative to srcDir>::<full name>`, a Test node's `ref.testId`), each with a message: see [Tests that must not start](/framework/run-tests/flows/#tests-that-must-not-start).
- **Flow folders.** `runFlowInProject` takes `outputDir` (the folder the tests' named screenshots go in; from 0.17.0). Each Test and Group node writes to its own folder inside it, so a test that runs in two nodes keeps both sets, and every flow `test` event has the `nodeId`. From 0.21.0 that folder is `<browser>/nodes/<node id>/`, one per browser run, and screenshot paths in a node's events and results are relative to `outputDir` with `/` separators (`<browser>/nodes/<id>/screenshots/...`), so `outputDir` joined with the path is the file. `nodeFolder(nodeId, browser)` returns the folder (`<browser>/nodes/<cleaned id>`) so an app need not rebuild the name. (0.18.0 to 0.20.0: `nodes/<node id>/`, paths relative to it, and `nodeFolder(nodeId)`.) It also takes `workers` (a number or a percentage; the same rules and default) and `workersEnv` (the value of `SAMURAI_WORKERS` to use when `workers` is absent), and runs the tests of all its Test and Group nodes, and of the branches of a Parallel node, on one shared pool of workers. A flow given `config` as an object stays on one worker.
- **Running again in the same process** imports ES-module specs afresh, so edits are seen.
- **Aborting** stops the test that is running (its browser is closed) and reports it and the remaining tests as failed with the message `Run aborted`.
- **Where things are read and written** follows `projectDir`: the config, `.env.<environment>`, `srcDir`, `result/report.json` (or `outputDir`) and `downloadsDir`. Framework logs go to `logs/` of the project folder too, while a run, a recording or a flow is in progress; before and after that (and in a process that never starts one) nothing is written to disk. Before 0.12.2 they went to `logs/` of the process's working directory.
- **Browser profile files.** Firefox needs a generated profile and app-data folder. They go in `browsers/` in the project folder, or in `dataDir`, or in the folder `SAMURAI_DATA_DIR` points to (highest priority). An app should point it at a folder it may write to, such as its user-data folder.
- **Firefox must be downloaded by the framework.** Launches use the pinned build from the cache, or a path set with `SAMURAI_FIREFOX_PATH` or `browserPaths`; they never download and never use the system browser. A missing build throws `BrowserNotInstalledError` (message: `Firefox 158.0 is not installed. Run: samurai browsers install firefox`). Call `installBrowser("firefox", { onProgress })` from the app to offer the download, and `browserStatus` to show whether it is there.

## Wiring flow inputs

From 0.21.0 the pure `flows` entry point has what a flow editor needs to show where a node's [inputs](/framework/run-tests/flows/#inputs-and-outputs) come from, without copying any rules:

```ts
import {
  checkFlow,
  flowFactsFrom,
  wiringAt,
} from "@revektory/samurai-framework/flows";

const facts = flowFactsFrom(tests, groups); // the results of listTests and listGroups
wiringAt(flow, "find", { facts });
// { orderId: { from: "node", nodeId: "purchase", output: "orderId" } }
checkFlow(flow, { tests: ids, groups: names, facts }); // also reports inputs with no source
```

- `FlowFacts` is `{ tests: { [testId]: { inputs: { name, default }[], outputs: string[] } }, groups: { [name]: testIds } }`. `flowFactsFrom(tests, groups)` builds it from `listTests` (`id`, `inputs`, `outputs`) and `listGroups` (`name`, `testIds`).
- `wiringAt(flow, nodeId, { facts })` gives each declared input of a Test or Group node an `InputWiring`: `{ from: "node", nodeId, output }`, `{ from: "expression", expression }`, `{ from: "default", value }` or `{ from: "none" }`. Without facts, or for a test the facts don't know, it is `{}`.
- `alwaysBefore(flow, d, n)` says whether node `d` always ran before node `n` (the rule wiring uses). `declaredInputs(node, facts)` and `declaredOutputs(node, facts)` give a node's declared names.
- `checkFlow(flow, { facts })` adds the input problems listed in [Flows](/framework/run-tests/flows/#inputs-and-outputs); without `facts` nothing new is reported. `scopeAt(flow, nodeId, environment, { nodes, facts })` and `expressionProblems(flow, environment, { nodes, facts })` take an options object and, with `facts`, know each keyed Test node's outputs as `nodes.<key>.<name>`.
- A node's overrides are stored in the flow file as `inputs: { [name]: { expression } | { useDefault: true } }` (`InputSource`).

`checkFlowInProject` and `runFlowInProject` build the facts from the project themselves.

## Capabilities and the resolved config

An app that loads each project's own copy of the framework meets several versions. Instead of checking version numbers, read what that copy says it can do:

```ts
import { CAPABILITIES } from "@revektory/samurai-framework/capabilities"; // from 0.16.0
CAPABILITIES.testIds; // true: listTests gives ids
```

A missing key, or a missing `capabilities` entry point, means "not supported". The flags: `groups`, `recorderToolbar`, `recorderFiles`, `flowsApi` (a number), `flowSteps`, `managedBrowsers`, `modifiers`, `skipReason`, `testIds`, `resolvedConfig`, `recorderStartStatus`, from 0.17.0 `writtenConfig` and `outputDir`, from 0.18.0 `flowNodeFolders`, and from 0.19.0 `assertionMatchers` (a number: 2 with the 0.19.0 matchers) and `pageAssertions`, from 0.20.0 `nodeFolder`, and from 0.21.0 `testInputsOutputs`, `flowPerBrowser`, `nodeFolder` 2 (it takes the browser), `flowNodeFolders` 2 (`<browser>/nodes/<id>/`, paths relative to `outputDir`) and `flowsApi` 3, and from 0.22.2 `assertionMatchers` 3 (the nine plain matchers in the codec), `actionSteps` (`check`, `uncheck`, `selectOption`, `hover`, `dblclick`, `clear`), `locatorForms` (`exact`, regex text and name, `getByPlaceholder`, `getByAltText`, `getByTitle`, the `getByRole` state options, `nth`, `first`, `last`, `filter`) and `recorderActionSteps` (the recorder writes `check`, `uncheck` and `selectOption`), and `aiAgent` (the `./agent` entry point), and from 0.24.6 `stepBrowsers` (a step's `browsers`, `skippedSteps` in results, `browsers` on the agent's `act` and `expect`), and from the next release `flowNotStarted` (`runFlowInProject`'s `notStarted`). Versions only add flags in practice, but nothing is promised: the shapes behind them may change.

`loadConfig({ projectDir, env })` from `@revektory/samurai-framework/project` returns the config the way a run uses it, as plain JSON (safe to send between processes): every default filled in, `srcDir` resolved, `browsers` always a list, `workersResolved` (what a run without `--workers` uses), `retries`, `forbidOnly`, `headless`, viewport, folders, logs (an `ignoreErrors` `RegExp` becomes `{ text, regexp: true, flags }`), network settings, each group with its browsers, the project's own step kinds, and every environment with its values merged the way a run merges them. A config with several environments and no `defaultEnvironment` does not throw: `environmentProblem` holds the message a run without `--env` would give. An invalid config throws like a run. The caller registers a TypeScript loader first (as for `runTests`), and the config file is read once per process.

To show and edit the config, pass `written: true` (from 0.17.0): `loadConfig({ projectDir, env, written: true })` returns `{ written, resolved }`. `written` is the config as the file states it, as plain JSON, with nothing filled in: an absent `workers` stays absent, and a config without `environments` has none. Patterns become `{ text, regexp, flags }` and steps become their kinds, as in `resolved`. For an invalid config this mode does not throw: `resolved` is left out and `error` holds the message a run would throw, so the file can still be shown and fixed. `writtenConfig(config)` does the same conversion for a config object you already have.

## Or use the command

`samurai run --json` prints the same events as JSON lines on stdout (framework logs go to stderr), and `samurai list --json` lists the tests. An app that doesn't want to write its own child-process wrapper can spawn the command and read the lines. See [Command line](/framework/reference/cli/).

## Using the pieces directly

```ts
import { parseSpec, applyEdit } from "@revektory/samurai-framework/steps";
import { Browser } from "@revektory/samurai-framework/browser";
import { applyRecorderEvent } from "@revektory/samurai-framework/recorder";

const { browser, page } = await Browser.launch("firefox", {
  port: 9301,
  headless: false,
});
await page.goto("https://example.com");
const recorder = await page.record({
  onEvent: (event) => {
    source = applyRecorderEvent(source, 0, event);
  },
});
// …the person uses the window…
await recorder.stop();
await browser.close();
```

`Browser.launch` also reads `samurai.config.ts` from the working directory (or the active project when called from `runTests`) for settings such as `bidi.commandTimeout` and `downloadsDir`; when you call it on its own, run the process in the project folder.

`recordSpec` takes `onStatus`, called with `{ state: "recording" | "paused", toolbar: boolean }`: once right after `onStarted` (from 0.16.0; before that it was not called at the start), then whenever the person pauses or resumes, or the toolbar fails or comes back on a page. Statuses that arrive while `onStarted` runs are sent after it. `RecordResult` always has every field (`files`, `missingFiles`, `filesIgnored`, `filesFolder`, `firstFiles`, `secrets`, `unsetSecrets`), empty or `false` when there is nothing to report. An app can show "Recording in the browser window" or "Paused in the browser window" from it.

**Recording with fixtures.** `use: { fixtures: { order: true } }` writes the fixtures into the test's own `use` before the recording starts, so they are set up first, before the page goes anywhere (and in every run of the test); without it the test keeps what it and its groups already use. `onFixture({ name, phase, status, durationMs?, outputs?, secretOutputs?, error? })` is called as each fixture starts and finishes its setup and, after the recording stops, its teardown; `outputs` are the declared ones that are not secret, and `secretOutputs` names the secret ones, without their values. A setup that fails ends `recordSpec` with a `ReplayError` before anything is recorded, after the fixtures already set up are cleaned up. `use.fixtureOptions: { order: { items: 2 } }` writes a fixture's option values too (`use: { orderOptions: { items: 2 } }`; `null` takes them out). `without: ["order"]` leaves fixtures out of this recording only, and the test keeps them. `onStarted` also gets `restart(use)`, which changes the fixtures mid-recording: it writes `use` into the test, tears the fixtures down, sets them up again and reloads the page at its URL, recording nothing meanwhile; the steps recorded so far stay, and a setup that fails rejects with a `ReplayError` while the recording goes on without fixtures. `RecordResult.use` is the test's own `use` as the spec now has it, with `fixtureOptions` when it sets any. While fixtures with outputs are set up, a value the person types, a URL they go to (each whole path segment or query value) or the whole text of a `toHaveText` or `toContainText` check that equals a non-secret output's value (at least 2 characters) is written as that output (`order.id`, `` `/orders/${order.id}` ``), and the test then destructures the fixture; when two outputs have the same value, the fixture set up first wins. After `restart(use)` the new fixtures' outputs count. Continuing a test (`replay`) gives the replayed steps the fixtures' values. The toolbar's Stop resolves `recordSpec` like a closed window, and `RecordResult.secrets` includes secrets added from the toolbar.

**Recording a login test.** `loginCheck: { fixtureLabel }` (next release) is for recording the login test of an [auth fixture](/framework/write-tests/fixtures/#fixtures-made-in-the-app): the toolbar shows a hint bar that names the fixture and offers Pick login check. The person picks the element that shows they're logged in, as for an assertion, and confirms it with Use as login check: that records a `toBeVisible` check on the element, as the Assert panel's Visible would, and calls `onLoginCheck({ locator, label })`. `locator` is the element's locator as code without `page.` in front (`getByRole("button", { name: "Log out" })`, with `frameLocator(...)` before it inside an iframe), which an auth fixture's `check: { locator }` takes as it is; `label` is how the toolbar names the element (`button "Log out"`). Change picks another, which calls `onLoginCheck` again (the first check stays in the test). Nothing is written to the fixture: that is up to the caller, for example when the recording is saved.

See [Recorder](/framework/write-tests/recorder/) for the codec, the recorder and the toolbar.

## Steps

A test body is read as a list of steps. The recorder only writes this restricted set, so reading it back is reliable:

| Step                 | Source                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `goto`               | `await page.goto("/login");`                                                                                                                  |
| `click`              | `await page.getByRole("button", { name: "Save" }).click();`                                                                                   |
| `fill`               | `await page.getByLabel("Email").fill("a@b.c");` (value may be `env.name`, `secrets.NAME` or `inputs.name`; optionally `, { output: "name" }`) |
| `press`              | `await page.getByLabel("New todo").press("Enter");` (also a chord, `press("Control+a")`)                                                      |
| `check`, `uncheck`   | `await page.getByLabel("Agree").check();` (no arguments)                                                                                      |
| `selectOption`       | `await page.getByLabel("Country").selectOption({ value: "nl" });` (also `"nl"`, `{ label }`, `{ index }`; one choice)                         |
| `hover`, `dblclick`  | `await page.getByRole("button", { name: "Menu" }).hover();` (no arguments)                                                                    |
| `clear`              | `await page.getByLabel("Search").clear();`                                                                                                    |
| `setInputFiles`      | `await page.getByLabel("Avatar").setInputFiles("files/avatar.png");` (also an array, `[]`)                                                    |
| `dropFiles`          | `await page.getByTestId("zone").dropFiles(["files/a.png", "files/b.png"]);`                                                                   |
| `expect`             | `await expect(locator).toHaveText("Saved");` (also `.not`; optionally `, { output: "name" }`)                                                 |
| `saveOutput`         | `await outputs.save("orderId", page.getByTestId("order"), /Order #(\d+)/);` (the pattern is optional)                                         |
| `waitForNetworkIdle` | `await page.waitForNetworkIdle();`                                                                                                            |
| `waitForTimeout`     | `await page.waitForTimeout(2000);` (a whole number of milliseconds)                                                                           |
| `screenshot`         | `await page.screenshot({ name: "after-sign-in" });` (also `fullPage: true`)                                                                   |
| `custom`             | Any other statement, kept verbatim                                                                                                            |

Locators in steps are chains of `locator`, `getByCss`, `getByText`, `getByLabel`, `getByRole` and `getByTestId`, optionally followed by `.withFallbacks(...)` with more chains. Expectations: `toBeVisible`, `toHaveText`, `toContainText`, `toHaveValue` (string or regex literal), `toHaveAttribute(name, expected)`, `toHaveCount(n)`, and from 0.19.0 `toBeHidden`, `toBeEnabled`, `toBeChecked`, `toHaveClass(expected)` and `toHaveCSS(name, expected)`. Page assertions are their own step kind, `expectPage` (`{ kind: "expectPage", not, expectation: { matcher: "toHaveURL" | "toHaveTitle", expected } }`), for `await expect(page).toHaveURL("/checkout");`; only the `page` identifier is read. Any other shape (options, variables) stays `custom`.

From 0.21.0 the codec reads and writes [test inputs and outputs](/framework/write-tests/organise/#inputs-and-outputs):

- `saveOutput` is `{ kind: "saveOutput", name, locator, pattern?: { source, flags } }`, for `outputs.save(...)` with a string name and a regex literal.
- `fill` has an optional `output`, and its `value` (a `TextValue`) can be `{ kind: "input", name }`, written `inputs.name`.
- `expect` has an optional `output`, read only with `toHaveText`, `toContainText`, `toHaveValue` and `toHaveAttribute` and never with `.not`; any other shape stays `custom`.

From 0.22.2 the codec types more of what the framework can do (each is `custom` before, and its capability key is in [Embedding in your own app](#capabilities-and-the-resolved-config)):

- **Action steps** (`actionSteps`): `{ kind: "check" | "uncheck" | "hover" | "dblclick" | "clear", locator }` and `{ kind: "selectOption", locator, option }`, where `option` is a `SelectChoice`: a string (the option's value or its label), `{ value }`, `{ label }` or `{ index }`. A list of options (`selectOption(["a", "b"])`), an object with several keys and any action with options (`check({ force: true })`) stay `custom`, and so do `pressSequentially`, `page.keyboard.press` and `setChecked`.
- **More matchers** (`assertionMatchers: 3`): `toBeFocused`, `toBeDisabled`, `toBeEditable`, `toBeAttached`, `toBeInViewport` and `toBeEmpty` without arguments, and `toHaveId`, `toHaveAccessibleName` and `toHaveAccessibleDescription` with a string or a regex literal (like `toHaveText`), each also with `.not`. A call with options (`toBeEditable({ editable: false })`) stays `custom`, and so do `toHaveJSProperty` and asymmetric matchers. These matchers don't save an `output`.
- **Locator forms** (`locatorForms`): `text` of `getByText` and `getByLabel` and the `name` of `getByRole` can be a regex (`{ regex: { source, flags } }`, like a `TextMatcher`); `getByText`, `getByLabel` and `getByRole` take `exact: true | false` (a regex takes no options), `getByPlaceholder`, `getByAltText` and `getByTitle` are new calls with `text` and `exact?`, and `getByRole` also takes `level`, `checked`, `pressed` (`true`, `false` or `"mixed"`), `expanded`, `selected`, `disabled` and `includeHidden`. A chain can continue with `{ method: "nth", index }`, `{ method: "first" }`, `{ method: "last" }` and `{ method: "filter", hasText }` (a string or regex); they narrow the calls before them, so a chain never starts with one. `has:`, `.and()`, `.or()` and `locator(selector, { has })` stay `custom`.
- `test.step(title, async () => { … })` stays one `custom` step: its body is statements of its own, which the flat step list and the `index` of an edit can't carry without nesting.

**Fixture outputs in steps** (next release): a step can read an output of a fixture the test destructures, `order.id` or `order.address.city`. The reference is `{ fixture, path }` (`FixtureOutputRef`; `path` is the dotted key in the fixture's value, each key a plain name):

- a `fill` value: `TextValue` `{ kind: "fixture", fixture: "order", path: "id" }`, written `order.id`;
- a part of a `goto` URL: `UrlTemplate.parts` takes `{ fixture, path }`, written `` `/orders/${order.id}` ``;
- a whole expected text (`ExpectedText`) of the text checks, `toHaveAttribute`, `toHaveURL` and `toHaveTitle`: `{ fixture, path }`, written `toHaveText(order.id)`.

`order.id` is read as a reference only when the test's callback destructures `order` under its own name, `order` is not a built-in fixture (`page`, `env`, `request`, `context`, ...) and no `store` step of the test stores a variable called `order`; anything else stays as it was (`custom`, or not a step). `applyEdit` adds the fixture to the callback's parameters when a step reads one it doesn't have, and refuses a reference it could not read back: on a built-in fixture or a stored variable, with a key that isn't a plain name, or in a test whose callback can't take another fixture.

**A step for some browsers** (`stepBrowsers`, from 0.24.6): any step but `custom` may have `browsers: ("firefox" | "chrome")[]`, the browsers it runs in. It is written as the step's statement in an `if` on the [`browserName` fixture](/framework/write-tests/fixtures/#fixtures):

```ts
if (browserName === "chrome") {
  await expect(
    page.getByRole("dialog", { name: "Allow location" }),
  ).toBeVisible();
}
if (["chrome", "firefox"].includes(browserName)) {
  await page.getByRole("button", { name: "Allow" }).click();
}
```

One browser is written with `===`, several with `includes`, in the order given; no `browsers` or an empty list is the plain statement. A list that names every browser is written as given (an editor that means "all browsers" leaves `browsers` out). Read back, only these two forms are a step: no `else`, a block with exactly one statement the codec reads and no comment in it, the name on the left of `===`, a list of two or more distinct browsers, and only `firefox` and `chrome`. Anything else (`!==`, `==`, a variable, an unknown browser, a second statement) stays `custom`. The step's range is the whole `if`, so editing, moving and removing it work as for any step. `applyEdit` adds `browserName` to the test's parameters when it writes such a step, and refuses an unknown browser or one listed twice (`applyEdit(): unknown browser "edge"; use firefox, chrome`). In a run, the result lists the steps a test skipped in its browser as `skippedSteps` (see [Reports](/framework/run-tests/reports/#the-report)).

An editor built on the codec must render the new members of `LocatorCall` (`text` and `name` are no longer always strings), `Expectation` and `Step`.

A `waitForTimeout` with a variable or a fractional number, or a `screenshot` with a path or any option besides `name` and `fullPage`, is `custom`. Specs written by 0.6 still parse; 0.6 reads the two new steps as custom code.

A statement is a known step only when its shape is exactly the emitted one. Extra arguments, unknown options, template strings with substitutions, or variables (`const link = …; await link.click()`) turn it into `custom` steps. Nothing is lost: custom code is written back unchanged.

## The codec

```ts
import { parseSpec } from "./src/steps/parse.js";
import { stepToSource } from "./src/steps/emit.js";
import { applyEdit } from "./src/steps/edit.js";

const source = readFileSync("src/tests/login.spec.ts", "utf8");

const tests = parseSpec(source); // tests, also inside describe(); each has steps with source ranges
tests[0].name; // "Login > signs in"
tests[0].steps[1].step; // { kind: "click", locator: { chain: [...], fallbacks: [] } }

stepToSource({ kind: "goto", url: "/home" }); // 'await page.goto("/home");'

const next = applyEdit(source, {
  op: "replace",
  test: 0,
  index: 0,
  step: { kind: "goto", url: "/home" },
});
```

`parseSpec` returns every test the runner lists, in the order they are written: plain `test(...)` calls, tests inside a `describe` (also `describe.skip`, `.fixme` and `.only`), and from 0.15.1 also `test.skip(...)`, `test.fixme(...)` and `test.only(...)`. A test with a modifier carries `modifier` (`"skip"`, `"fixme"` or `"only"`) as the runner applies it: a `describe` around it counts, and a skip wins over a focus. With it comes `reason` when the skip or fixme has a `{ reason }` written as a string. `test.skip(condition, reason)` written inside a test is a `custom` step of that test, not a test of its own.

From 0.16.0 each parsed test also has `start` and `end`: the whole `test(...)` statement, with the comments and blank line above it, and `removable`, which is `false` when the call is not a statement of its own (a `for` or `if` body without braces, or an arrow's expression body such as `list.forEach(() => test(...))`).

From 0.21.0 a parsed test also has `inputs` (`{ name, default }[]`, in source order) and `outputs` (names) from its options object, each absent when the list is missing or empty, `options` (the range of the options object, when there is one) and `titleEnd` (the offset just after the title, where an options object goes).

`parseSpecFile(source)` returns `{ tests, unparsed }`; `parseSpec` is its `tests`. `unparsed` lists the tests and `describe` blocks the codec cannot read, each `{ kind: "test" | "describe", start, end, reason }`: `"dynamic-title"` when the title is built in code, `"not-inline"` when the function is not written in place with a block body, and from 0.21.0 `"dynamic-options"` when a test's options object is not a literal the codec can read (`{ inputs: defaults }`, a variable). The tests inside an unreadable `describe` are not returned (their names would lack its title). Comparing `listTests` with `tests` and `unparsed` explains why a listed test can't be edited.

`applyEdit(source, edit)` returns the new source. Edits address a test by its index in `parseSpec`'s result:

| Edit                                         | Effect                                                                                                                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `{ op: "replace", test, index, step }`       | Rewrites one statement                                                                                                                                                                                                         |
| `{ op: "insert", test, index, step }`        | New step at `index` (`index` equal to the step count appends)                                                                                                                                                                  |
| `{ op: "remove", test, index }`              | Deletes the statement's lines, with the comments above it                                                                                                                                                                      |
| `{ op: "move", test, from, to }`             | Moves a step so it ends up at `to` (its comments stay behind)                                                                                                                                                                  |
| `{ op: "remove-test", test }`                | Removes the whole test with the comments and blank line above it (0.16.0). Throws when the test is not `removable`. For several tests, remove the last one first                                                               |
| `{ op: "declare", test, inputs?, outputs? }` | Sets the test's `inputs` (`{ name, default }[]`) and `outputs` in its options object (0.21.0). A list given replaces that list, one left out stays. When both end up empty the options object goes, unless it holds a `reason` |

A step that saves an output the test doesn't declare yet adds it to the test's `outputs`, and a step that reads `env`, `secrets`, `inputs` or `outputs` adds the fixture to the test's parameters. A step that reads an input the test doesn't declare is refused (`applyEdit(): input "x" is not declared`): `declare` it with its default first. An `expect` with an `output` on a matcher that can't save one, or with `.not`, is refused, and so is a name `test()` would reject.

Only the touched statement changes; formatting and comments elsewhere stay byte for byte. Inserted code copies the neighbours' indentation and is written on one line with double quotes, so run a formatter (Trunk does this on commit) if you want it wrapped. An out-of-range position throws `RangeError`.

`locatorFromSpec(page, spec)` (`src/steps/build.ts`) builds the real locator for a step's locator spec, which is what a step runner needs.

## Fixtures from code

`listFixtures({ projectDir })` lists the project's fixtures (see [Describing a fixture for the catalog](/framework/write-tests/fixtures/#describing-a-fixture-for-the-catalog)). Three more functions are what the app's fixture screens use.

**Check one fixture.** `checkFixture` (from `/runner`) is what `samurai fixtures check` runs:

```ts
import { checkFixture } from "@revektory/samurai-framework/runner";

const result = await checkFixture({
  projectDir: "/work/shop",
  name: "order",
  environment: "staging",
  onEvent: (event) => console.log(event), // { type: "phase", phase, status, summary? } or { type: "log", at, text }
});
result.status; // "passed" or "failed", with failedIn: "setup" or "teardown"
result.setup.summary; // "POST /orders": what the phase did, when it passed
result.teardown.summary; // "DELETE /orders/o-42"
result.outputs; // { id: "o-42" }: the declared outputs that are not secret
result.secretOutputs; // ["token"]: names only
result.log; // [{ at: 1765890000000, text: "POST /orders → 201" }, …]
```

It opens a browser (the config's first, or `browser`; `headless` by default, `port`, `signal` to stop), sets the fixture up as a test that attaches it would get it (its dependencies first, option values from the config and the environment; `auto` fixtures it does not need are left out) and tears it down, then closes the browser. `setup` and `teardown` each have a `status`, `durationMs` and an `error`; `teardown.status` is `"not-run"` when the setup failed. A phase that passed also has a `summary` of what it did, which the finished `phase` event carries too: the requests the `request` fixture made in it, without their status (`"POST /orders, POST /orders/4812/pay"`); for an `auth` fixture's setup `"Logged in, check passed"` or `"Restored session, check passed"` (without `, check passed` when it has no check); for a `network` fixture `"2 rules applied"` (`"1 rule applied"`), or `"34 requests in the file"` when it replays a HAR file, and `"Rules removed"` (a HAR file's teardown: `"Nothing to clean up"`). A teardown that made no requests says `"Nothing to clean up"`; a setup that made none has no `summary`, and neither has a phase that failed. The log has a line for each request the page or the `request` fixture makes (`POST /orders → 201`, the path relative to `baseURL` when it is under it), each page the page opens (`open /account`) and what an `auth` fixture reports (`logged in with "Log in"`, `check passed: /account`). For a `network` fixture the check opens `baseURL` after the setup, waits for the network to be idle and gives `network: { fulfilled, aborted, delayed }`, what its rules did; a fixture that replays a HAR file gives `har: { fromFile, notInFile, blocked }` instead (`blocked` is true when requests not in the file are failed, false when they are sent on), and the log has a line per request it answered: `GET /api/cart → from file 200`, `GET https://js.example.com/v3 → not in file, blocked` (or `let through`). Errors, outputs and log lines are masked like everything else a run reports. It throws `checkFixture(): ...` for a fixture the project does not have or the environment turns off, before a browser starts.

**What uses a fixture.** `fixtureUses({ projectDir })` (from `/runner`) returns, for each fixture by name, `{ tests, groups, flows, auto }`. A test (`{ id, file, name }`, the `id` as `listTests` gives it) uses a fixture its own `use.fixtures` attaches, its function destructures, or one of its groups attaches, unless it turns the fixture off with `false`; a group uses one its `use.fixtures` attaches; a flow (by id) uses one that a test of its test or group nodes uses. Environments are not counted. `auto` is `true` for a fixture every test gets: an `auto` one, or one the config's own `use.fixtures` attaches. The specs are read with the codec, not imported, so a test the codec cannot read is not counted, and neither are `test.use()` calls.

**Rename and remove.** `renameFixture(source, from, to)` and `removeFixture(source, name)` (from `/steps`) change one spec file's text and return it; the rest stays byte for byte.

- `renameFixture` renames, in every test, the key in `use.fixtures`, the options key (`orderOptions` to `invoiceOptions`), the test function's parameter (`{ order }` to `{ invoice }`) and everything in the test that reads it (`order.id`), and the same keys in `test.use({ … })` calls. It throws `renameFixture(): ...`, changing nothing, when a test that names the fixture cannot be read: the codec cannot read the test, the function does not destructure its fixtures, or the test declares a variable of that name itself.
- `removeFixture` takes the fixture out of every `use.fixtures` and `test.use({ … })` call, with its options; a `use` left empty goes. The parameter and the steps that read it stay.

Both check the names (`/^[a-z][A-Za-z0-9]*$/`). The config (`use`, groups and environments) is not changed: edit it with `editConfig` from `/project`.

## Recording from the command line

`samurai record <spec>` records into a spec file in one go: see [Command line](/framework/reference/cli/#samurai-record-spec). From code, `recordSpec({ file, create?, test?, at?, url?, environment?, signal? })` (from `/recorder`) does the same and resolves when `signal` aborts, the window closes or Stop is pressed on the toolbar. `onStatus({ state: "recording" | "paused", toolbar })` is called when the recording is paused or resumed or the toolbar fails or comes back on a page. There is no initial call: until the first one, the status is `{ state: "recording", toolbar: true }`.

## Recording

```ts
const recorder = await page.record({
  onEvent: (event) => {
    /* { op: "insert" | "replace", index, step } */
  },
  at: 0, // index the first recorded step gets
  initialGoto: true, // write the page the recording starts on as a goto
  baseURL: "https://app.test",
});
// …a person uses the browser window…
await recorder.stop();
```

Write events into a spec with the codec:

```ts
import { applyRecorderEvent } from "@revektory/samurai-framework/recorder";

source = applyRecorderEvent(source, testIndex, event);
```

An `insert` event can carry `declare: { name, default }` (from 0.21.0, when Insert adds a new input): `applyRecorderEvent` declares that input first, unless the test already has it.

What the person does and the steps that come out are in [Recorder](/framework/write-tests/recorder/#what-it-records).

### Recording from the middle of a test

Pass `at` (the number of steps before the new ones) and `initialGoto: false`. The engine numbers the new steps from `at`; the caller must bring the browser to the state steps `0…at-1` lead to, for example by running them first. The engine does not replay anything.
