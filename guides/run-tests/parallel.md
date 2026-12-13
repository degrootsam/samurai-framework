---
title: "Parallel runs and retries"
description: "Workers, sharding over machines, retries and flaky tests"
---

Tests run side by side in worker processes, so a suite finishes sooner. A failing test can be run again by itself.

## Parallel runs

By default a run uses half the CPUs as workers (`--workers`, `SAMURAI_WORKERS` or `workers` in the config change that, see [Workers](#workers)). With more than one worker, tests run at the same time:

```sh
npx samurai run --workers 4
npx samurai run --workers 50%
npx samurai run --workers 1      # one after the other, in this process
```

How it works:

- The unit of work is one test in one browser. A test in two browsers is two items. That is the default: the tests of one file may go to different workers (so unlike Playwright, whose unit is the file, unless `fullyParallel` is on). [`fullyParallel: false`](#fully-parallel) makes the file the unit, and a [serial block](/framework/write-tests/organise/#serial-mode) is always one unit.
- The main process starts up to `workers` child processes (never more than there are items) and hands each free worker the next item in the queue, so a slow test does not hold up the others. A worker imports the specs once, then runs one test at a time with its own browser.
- Results come back as tests end. The console prints each line then, and `onEvent` gets the events then, so the order can differ from the order of the tests. The summary and `result/report.json` list the tests in the usual order, and each result has a `worker` (the index of the worker that ran it).
- The items of one unit (a file with `fullyParallel: false`, a serial block) go to one worker, one after the other, in the order of the tests. No other worker takes them. Retries of a serial block are done by the main process: it asks the worker to leave and queues the block again for a new one (see [Serial mode](/framework/write-tests/organise/#serial-mode)).
- Retries happen inside the worker that ran the test: it runs the attempts one after the other with a fresh browser each, and reports the test once, at the end (see [Retries](#retries)). A worker that dies fails the test without a retry.
- Each worker has its own browser debugging port (the run's [`--port`](/framework/reference/cli/#samurai-run) plus the worker's index) and, from the second worker on, its own browser profile folder (`browsers/profiles/<browser>-w<index>`). Downloads and screenshots already have a folder per test.

When something goes wrong:

- A worker that dies in the middle of a test (a test that calls `process.exit`, a crash) fails that test with `The worker process exited (code N)`, takes its browser with it, and is replaced. The other tests go on.
- Workers that exit before they are ready three times in a row (the project cannot be loaded, say) fail the whole run with `The worker process exited before it was ready (code N)`.
- An abort (Ctrl+C, `signal`) stops the running tests, reports the queued ones as failed with `Run aborted`, and closes the workers.

`beforeAll` and `afterAll` [hooks](/framework/write-tests/fixtures/#hooks) run once per worker: a worker runs the `beforeAll` of a block before the first test of it that it gets, and its `afterAll` when it is told to leave at the end of the run. The run waits for the workers to finish their `afterAll` hooks (up to a minute each) before it ends.

`describe.configure({ mode: "parallel" })` (or `describe.parallel`) lets the tests of a block go to different workers even with `fullyParallel: false`.

A run stays in this process, with no workers, when `workers` is 1, when there is only one test to run, or when the config is passed as an object (`runTests({ config })`): a worker reads `samurai.config.ts` from the project folder, and an object with functions in it cannot be sent to another process. If you asked for more than one worker in that case, a warning says `workers needs samurai.config.ts in the project folder; running on one worker`.

Tests that run side by side need to be independent:

- They must not share an account, a cart or other data. Give each test its own, or use the `workerIndex` [fixture](/framework/write-tests/fixtures/#fixtures) (0, 1, 2, …) to pick one per worker.
- A group whose tests have to run one at a time can say so with `workers: 1` ([Groups](/framework/reference/configuration/#groups)).
- A flow's Parallel node uses the same workers, see [Flows](/framework/run-tests/flows/#parallel).

## Workers

`workers` is how many tests run at the same time. Each test (in one browser) runs in a worker process of its own, with its own browser, so tests do not share state. The default is half the CPUs (`max(1, floor(cpus / 2))`); `workers: 1` runs the tests one after the other.

```ts
workers: 4,        // four at a time
workers: "50%",    // half the CPUs
```

A group can hold back its own tests: `{ name: "checkout", workers: 1 }` means no two tests of that group run at the same time, even when the run uses more workers (for tests that share an account or data). Only `1` has an effect on a group; any other whole number is accepted and ignored. Tests outside the group still run beside it.

The first that is set wins: `--workers`, then `SAMURAI_WORKERS`, then `workers` in the config, then the default. A run with one test, or with a config passed as an object (not read from `samurai.config.ts`), stays on one worker. See [Parallel runs](#parallel-runs).

## Fully parallel

`fullyParallel` says whether the tests of one file may run on different workers.

```ts
fullyParallel: false,   // the tests of a file stay together, in order, on one worker
```

- **Not set** (the default) or `true`: the unit of work is one test. A free worker takes the next test, whatever file it is in. Playwright's default is the file.
- **`false`** makes the file the unit, as in Playwright: all the tests of a file run one after the other on one worker, and different files go to different workers. A file's `beforeAll` hooks run on that one worker, not on every worker that would have got one of its tests. `test.describe.configure({ mode: "parallel" })` (or `describe.parallel`) frees the tests of one block again.
- **A serial block** ([Serial mode](/framework/write-tests/organise/#serial-mode)) is never split, whatever this says.
- It also decides what `--shard` keeps together: with `true`, single tests are dealt out; otherwise whole files ([Sharding](#sharding)).

A value that is not `true` or `false` is an error: `fullyParallel must be true or false, got "yes"`.

## Sharding

`--shard=current/total` runs one slice of the selected tests, so a CI job can split a suite over several machines:

```sh
npx samurai run --shard=1/3     # machine 1 of 3
npx samurai run --shard=2/3
npx samurai run --shard=3/3
```

- **What is split.** The tests that are selected (after `--group`, `--grep`, `--file` and `test.only`). Each test is in exactly one shard: the shards are disjoint and together hold everything. The order of the tests inside a shard is the usual one.
- **Whole files and blocks.** A file goes to one shard, and a [serial block](/framework/write-tests/organise/#serial-mode) is never split. With [`fullyParallel: true`](#fully-parallel), or in a `describe` in `"parallel"` mode, single tests are dealt out instead. The groups are taken in order and cut where the tests, counted in order, fall into `total` equal ranges, as Playwright does: a group goes to the shard that holds its first test. The split depends only on the tests and the config, so it is the same on every machine.
- **Browsers.** The tests are split, not the browsers: every shard runs its tests in all browsers of the run.
- **The report** of a shard has `"shard": { "current": 1, "total": 3 }` next to `environment` and `browsers`, and the `run-start` event has it too. Merging the reports of the shards is up to you.
- **A shard without tests** (more shards than files or blocks) succeeds, starts no browser and says so: `Shard 3/3 has no tests to run`. Its report has an empty `tests` list.
- **Exit code and summary** are those of the tests in the shard. `--shard` applies to `samurai run`; `samurai list` ignores it. A value that is not `current/total` with `1 <= current <= total` is exit code 2: `--shard: expected current/total with 1 <= current <= total, got "4/3"`.
- From code: `runTests({ shard: { current: 1, total: 3 } })`.

## Retries

A test that fails is run again, each time with a fresh browser, up to `retries` more times (config `retries`, `--retries <n>` or `SAMURAI_RETRIES`; the default is 0, so nothing is run again). It stops at the first pass.

```sh
npx samurai run --retries 2    # a failing test gets up to three runs in all
```

- **What is run again.** Every failure: an error, a failed assertion, a timeout. Not an aborted run, and not a test that skips itself (`test.skip(condition)`): it ends there. A worker process that dies during a test fails the test without a retry (the pool starts a new worker for the next test).
- **Hooks.** `beforeEach` and `afterEach` run again with every attempt. `beforeAll` and `afterAll` belong to the worker and do not run again.
- **Serial blocks** are run again as a whole, see [Serial mode](/framework/write-tests/organise/#serial-mode).
- **Flaky.** A test that passes after a failed attempt is a pass: the run does not fail. Its result says `flaky: true` and keeps the errors of the failed attempts (`previousAttempts`), so flaky tests can be found. See [the report](/framework/run-tests/reports/#tests-that-were-run-again).
- **A test that fails every attempt** is reported once, as failed, with the last attempt's error and the earlier ones in `previousAttempts`.
- **Screenshots** of a retry go to a `retry-<n>` folder next to the first attempt's, so no attempt overwrites another.

Retries hide a test that is unreliable, they do not fix it: treat a flaky result as a bug to look at.

The first that is set wins: `--retries`, then `SAMURAI_RETRIES`, then `retries` in the config, then 0. There is no `retries` per group.

## Quarantine

A test that fails now and then, and that you cannot fix today, can be put in quarantine: it still runs and is still reported, but its failure does not fail the run. List it in `samurai.quarantine.json` next to `samurai.config.ts`, and commit the file with your tests:

```json
{
  "tests": [
    {
      "id": "checkout.spec.ts::Checkout > pays",
      "since": "2026-12-14",
      "note": "times out on staging, see issue 42"
    }
  ]
}
```

- **`id`** is the test's id: its spec file relative to `srcDir`, `::`, and its full name (`describe` titles and the test title joined with `>`). `samurai list --json` prints it. An id that matches no test does nothing.
- **`since`** (when it was put in quarantine) and **`note`** (why) are optional and only for people: the run does not read them.
- **A quarantined test that fails** has `quarantined: true` in its result, and the run `status` stays `"success"` when every failure is quarantined, so the exit code is 0. The console marks it, `✖ Checkout > pays (1.5s) (quarantined)`, prints its error like any failure, and counts it apart: `1 quarantined failure, 5 passed`.
- **A quarantined test that passes** is a plain pass. Take it out of the file once it is fixed.
- **Retries** still apply: a quarantined test is run again first, and only its last attempt counts.
- **`--no-quarantine`** ignores the file for one run, so every failure counts (`runTests({ quarantine: false })` from code). Without a file every test counts.
- A file that is not valid is a configuration error before any browser starts (exit code 2), naming the file: `samurai.quarantine.json: not valid JSON (...)`, or `samurai.quarantine.json: tests[0].id must be the test's id, ...`.
- [Flows](/framework/run-tests/flows/) respect the file too: a node whose only failures are quarantined passes.

Quarantine hides a failure, it does not fix it: keep the list short and look at what is in it.
