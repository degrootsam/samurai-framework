---
title: "In CI"
description: "GitHub Actions and other CI: the commands, caching the browsers, secrets and exit codes"
---

Run your tests on every change. A pipeline needs three things: the dependencies, the browser, and the secrets your tests read.

## GitHub Actions

```yaml title=".github/workflows/tests.yml"
name: Tests

on:
  pull_request:

jobs:
  tests:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - uses: actions/cache@v4
        with:
          path: ~/.cache/samurai/browsers
          key: browsers-${{ runner.os }}-${{ hashFiles('**/package-lock.json') }}
      - run: npx samurai browsers install firefox
      - run: npx samurai run --env staging
        env:
          SAMURAI_SECRET_TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
      - if: always()
        uses: actions/upload-artifact@v4
        with:
          name: test-report
          path: result/
```

The job fails when a test fails. Most CI systems set `CI`, so the browser runs [without a window](/framework/run-tests/browsers/#headless) and needs no option.

## Another CI system

Run the same commands, in this order:

```sh
npm ci
npx samurai browsers install firefox
npx samurai run --env staging
```

- **Cache the browsers.** Keep `~/.cache/samurai/browsers` between runs, keyed on your lockfile, because a new framework version can need a newer browser. On a Mac the folder is `~/Library/Caches/samurai/browsers`, on Windows `%LOCALAPPDATA%\samurai\browsers`. Or set `SAMURAI_BROWSERS_PATH` to one folder everywhere.
- **On a minimal Linux image,** install the libraries Firefox needs first, such as `apt-get install -y libgtk-3-0 libasound2 libx11-xcb1 libdbus-glib-1-2`. The download holds the browser only.
- **Secrets** are environment variables that start with `SAMURAI_SECRET_`. See [Environments and secrets](/framework/write-tests/environments/).
- **A large suite** can be split over several machines with [sharding](/framework/run-tests/parallel/#sharding).

## Exit codes

| Code | Meaning                                   |
| ---- | ----------------------------------------- |
| 0    | Every test passed                         |
| 1    | A test failed                             |
| 2    | A mistake in the command or configuration |

## forbidOnly

`forbidOnly` refuses a run when a spec contains `test.only` or `describe.only`, so a forgotten focus cannot quietly shrink the suite on CI. The default is `true` when the `CI` environment variable is set and `false` otherwise; the config wins either way (`forbidOnly: false` allows `.only` on CI).

The run stops before any test starts and one error lists every focused test, in every spec the run loads (also in tests that `--grep` or `--group` leave out; specs that `--file` does not load are not looked at):

```text
test.only is not allowed (forbidOnly): tests/checkout.spec.ts: pays
test.only is not allowed (forbidOnly): tests/login.spec.ts: block > inside
```

On the command line that is exit code 2 with the message on stderr; `runTests` rejects with it. `samurai list` is not affected.

## Flows

The same setup as the tests: install, then run the flows. The step fails the job when a flow fails, and the reports are kept as an artifact.

```yaml
name: Flows

on:
  pull_request:

jobs:
  flows:
    name: Flows (Firefox)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - uses: actions/cache@v4
        with:
          path: ~/.cache/samurai/browsers
          key: browsers-${{ runner.os }}-${{ hashFiles('**/package-lock.json') }}
      - run: npx samurai browsers install firefox
      - name: Check flows
        run: npx samurai flow check
      - name: Run flows
        run: npx samurai flow run --all --env staging
        env:
          SAMURAI_SECRET_TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
      - name: Upload reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: flow-reports
          path: result/flows/
          if-no-files-found: ignore
```

`CI` is set on GitHub Actions, so the browser runs headless. The Firefox preinstalled on the runner is not used: the framework launches the build `samurai browsers install` downloads (see [Which browser runs](/framework/run-tests/browsers/#install-the-browsers)).
