---
title: "Parallel runs and retries"
description: "Workers, sharding over machines, retries and flaky tests"
---

Run tests side by side so a suite finishes sooner, split it over machines, and run failing tests again.

## Parallel runs

By default a run uses half the CPUs, one test per worker:

```sh
npx samurai run --workers 4
npx samurai run --workers 50%
npx samurai run --workers 1      # one after the other
```

- Each test runs in its own browser, so tests share nothing.
- Tests of one file can run on different workers. Unlike Playwright, this is the default; see [Fully parallel](#fully-parallel).
- Lines print as tests finish. The report keeps the usual order.
- A crashing test fails on its own; the others go on.
- `beforeAll` and `afterAll` [hooks](/framework/write-tests/fixtures/#hooks) run once per worker.

Tests that run side by side must not share data:

- Give each test its own account, or pick one by the `workerIndex` [fixture](/framework/write-tests/fixtures/#fixtures).
- A group that must run one test at a time sets `workers: 1` ([Groups](/framework/reference/configuration/#groups)).
- Tests that build on each other go in a [serial block](/framework/write-tests/organise/#serial-mode).

## Workers

```ts
workers: 4,        // four at a time
workers: "50%",    // half the CPUs
```

The first that is set wins: `--workers`, `SAMURAI_WORKERS`, `workers` in the config, then half the CPUs.

## Fully parallel

`fullyParallel` decides whether a file's tests may run on different workers:

| Value             | Unit of work               |
| ----------------- | -------------------------- |
| not set or `true` | One test                   |
| `false`           | One file, as in Playwright |

- `describe.parallel` frees a block's tests again.
- A serial block is never split.

## Sharding

Split a suite over several machines:

```sh
npx samurai run --shard=1/3     # machine 1 of 3
npx samurai run --shard=2/3
npx samurai run --shard=3/3
```

- Each test lands in exactly one shard, the same on every machine.
- Whole files stay together, unless `fullyParallel: true`. Serial blocks always do.
- Every shard runs in all browsers of the run.
- Each shard writes its own report.
- A shard with no tests passes.

## Retries

Run a failing test again, with a fresh browser each time:

```sh
npx samurai run --retries 2    # up to three runs in all
```

- Any failure is retried; an aborted run isn't.
- A pass after a failure is **flaky**: it counts as a pass, marked `flaky: true` in the [report](/framework/run-tests/reports/#tests-that-were-run-again).
- A serial block runs again as a whole.
- Set it with `--retries`, `SAMURAI_RETRIES` or `retries` in the config. Default 0.

Retries hide an unreliable test; they don't fix it. Treat a flaky result as a bug.

## Quarantine

A test you can't fix today can go in quarantine: it still runs and is reported, but its failure doesn't fail the run. List it in `samurai.quarantine.json` next to `samurai.config.ts`, and commit it:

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

- `id` is the spec file, `::` and the full test name. `samurai list --json` prints it.
- `since` and `note` are for people.
- A quarantined failure shows as `(quarantined)` and the run still passes.
- `--no-quarantine` makes every failure count for one run.
- [Flows](/framework/run-tests/flows/) respect the list too.

Keep the list short and look at what's in it.
