---
title: "Flows"
description: "Chain tests into a graph with conditions, variables and parallel branches; its steps are in Flow steps"
---

A flow runs tests in an order you draw: log in, wait, branch on a variable, run the checkout group. You draw flows in the SAMURAI app and run them anywhere with `samurai flow`.

Each flow is a JSON file in `flows/`, next to `samurai.config.ts`:

```text
flows/
  checkout.flow.json
  smoke.flow.json
```

The file name (without `.flow.json`) is the flow's id.

## The file

```json
{
  "id": "checkout",
  "name": "Checkout",
  "version": 1,
  "envDefault": "staging",
  "nodes": [
    { "id": "start", "kind": "start", "position": { "x": 0, "y": 0 } },
    {
      "id": "n1",
      "kind": "test",
      "title": "Login",
      "onFailure": "stop",
      "ref": { "testId": "login.spec.ts::signs in" },
      "position": { "x": 0, "y": 100 }
    },
    { "id": "end", "kind": "end", "position": { "x": 0, "y": 200 } }
  ],
  "edges": [
    { "id": "e1", "source": "start", "target": "n1" },
    { "id": "e2", "source": "n1", "target": "end" }
  ]
}
```

- `onFailure`: `"stop"` (default) ends the flow; `"continue"` goes on.
- A test is named by `<spec file>::<full test name>`; a group by its [name](/framework/reference/configuration/#groups).
- `key` names a node in [expressions](#expressions).
- `envDefault` is the environment when `--env` isn't given.

## Nodes

| Kind           | Label        | Does                                                                |
| -------------- | ------------ | ------------------------------------------------------------------- |
| `start`, `end` | Start, End   | Where the flow begins and ends                                      |
| `test`         | Test         | Runs one test                                                       |
| `group`        | Group        | Runs a group's tests                                                |
| `set-variable` | Set variable | Sets `vars.<name>` from an expression                               |
| `condition`    | Condition    | Follows the `true` or `false` branch                                |
| `parallel`     | Parallel     | Runs its branches at the same time                                  |
| `wait`         | Wait         | Waits some milliseconds                                             |
| `api`          | HTTP request | Sends a request. See [Flow steps](/framework/reference/flow-steps/) |

Skipped tests count as passed.

### Parallel

- Branches share the run's [workers](/framework/run-tests/parallel/#workers): with `workers: 2`, two tests run at a time.
- Each branch has its own copy of `vars`. If two branches set the same variable differently, the node fails.
- A branch that fails with `onFailure: "stop"` cancels the others.

### Browsers

A flow runs **once per browser** its nodes use, one browser after the other.

- A Group node uses the group's [browsers](/framework/run-tests/browsers/#choose-the-browsers); a Test node the project's.
- In each browser's run, nodes for other browsers are skipped.
- Each browser's run has its own variables and outputs, and fails on its own.

## Inputs and outputs

A flow passes one test's [outputs](/framework/write-tests/organise/#inputs-and-outputs) to later tests' inputs. A Purchase test saves `orderId`, and a Find order test after it gets it.

- An input takes the output of the same name from the closest Test node that **always** ran before it. A node on one side of a Condition doesn't count.
- Override it on the node:

  ```json
  "inputs": {
    "orderId": { "expression": "vars.order" },
    "email": { "useDefault": true }
  }
  ```

- If the value isn't there at run time, the node fails before its tests start.
- Don't save secrets as outputs: they arrive masked.

`samurai flow check` warns about an input with no source.

## Expressions

Conditions and Set variable use expressions such as `vars.order > 0 && nodes.login.status == "passed"`:

| Root                 | Holds                                                         |
| -------------------- | ------------------------------------------------------------- |
| `env.<name>`         | The environment's variables                                   |
| `vars.<name>`        | Variables set earlier in the flow                             |
| `nodes.<key>.<name>` | An earlier node's `status`, `durationMs`, `error` and outputs |
| `run.<name>`         | `environment`, `trigger`, `startedAt`                         |

## `samurai flow check`

```sh
npx samurai flow check                  # every flow
npx samurai flow check checkout smoke   # these two
```

Checks the flow without a browser: the graph, the settings, the expressions, and that the tests, groups, variables and inputs exist.

```text
checkout:
  ✖ error   verify (Verify order): Unknown step: database
  ! warning pay (Pay): ...
```

Options: `--env`, `--json`.

## `samurai flow run`

```sh
npx samurai flow checkout -e staging --headless
npx samurai flow run checkout smoke       # in this order
npx samurai flow run --all                # every flow
```

It checks first and won't start a flow with errors. Options are those of [`samurai run`](/framework/reference/cli/#samurai-run).

```text
Flow "Checkout" against staging in firefox
  ✔ Login (1.2s)
  ✔ Set variable vars.order (0ms)
  ◇ Condition → true (1ms)
  ✖ Checkout with saved card (4.8s)
      expect(locator).toHaveText …
  ✔ Verify order (210ms)

1 failed, 3 passed, 1 not run (8.4s)
Report: result/flows/checkout.json
```

- `✔` passed, `✖` failed, `◇` condition, `⊘` skipped.
- [Retries](/framework/run-tests/parallel/#retries) apply to the tests in the flow.
- Ctrl+C cancels the flow and still writes the report.

### Exit codes

| Code | Meaning                                                           |
| ---- | ----------------------------------------------------------------- |
| 0    | Every node that ran passed                                        |
| 1    | A node failed or the run was cancelled; for `check`, errors found |
| 2    | Usage or flow-file error, or the flow has errors                  |

### The report

Every run writes `result/flows/<id>.json`:

```json
{
  "flow": "checkout",
  "name": "Checkout",
  "environment": "staging",
  "status": "failed",
  "startedAt": "2026-10-08T09:00:00.000Z",
  "durationMs": 8400,
  "tests": [
    {
      "nodeId": "n1",
      "name": "signs in",
      "browser": "firefox",
      "status": "success",
      "duration": 1180.4
    }
  ],
  "runs": [
    {
      "browser": "firefox",
      "summary": {
        "status": "failed",
        "nodes": { "n1": { "status": "passed", "durationMs": 1200 } },
        "vars": { "order": 42 }
      }
    }
  ]
}
```

- `status` is `passed`, `failed` or `cancelled`.
- `runs` has one entry per browser, with each node's result and the variables.
- `tests` has every test result, tagged with its node.
- Secrets are masked.

### Tests that must not start

From code, `runFlowInProject({ notStarted })` keeps tests from starting, by test id with a message. Their nodes fail at once with that message.

## From code

`runFlowInProject` and `checkFlowInProject` from `@revektory/samurai-framework/flows/run` do what the commands do. See [Embedding in your own app](/framework/reference/embedding/).
