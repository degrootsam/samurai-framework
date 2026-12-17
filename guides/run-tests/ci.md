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

- **Cache the browsers** between runs, keyed on your lockfile:

  | OS      | Folder                              |
  | ------- | ----------------------------------- |
  | Linux   | `~/.cache/samurai/browsers`         |
  | macOS   | `~/Library/Caches/samurai/browsers` |
  | Windows | `%LOCALAPPDATA%\samurai\browsers`   |

  Or set `SAMURAI_BROWSERS_PATH`.

- **On a minimal Linux image,** install Firefox's libraries first: `apt-get install -y libgtk-3-0 libasound2 libx11-xcb1 libdbus-glib-1-2`.
- **Secrets** are environment variables that start with `SAMURAI_SECRET_`. See [Environments and secrets](/framework/write-tests/environments/).
- **Trusted branches only.** A SAMURAI token in CI (to publish a version or start a cloud run) and your secrets belong to pipelines of your own branches. Never give them to merge requests or pull requests from forks: their code runs on your runners with your app's secrets.
- **A large suite** can be split over several machines with [sharding](/framework/run-tests/parallel/#sharding).

## Exit codes

| Code | Meaning                                   |
| ---- | ----------------------------------------- |
| 0    | Every test passed                         |
| 1    | A test failed                             |
| 2    | A mistake in the command or configuration |

## forbidOnly

On CI, a run with `test.only` or `describe.only` in it is refused, so a forgotten focus can't quietly shrink the suite. The error lists every focused test:

```text
test.only is not allowed (forbidOnly): tests/checkout.spec.ts: pays
```

It's on when `CI` is set. Set `forbidOnly: false` in the config to allow `.only`.

## Flows

The same setup, then check and run the flows. The job fails when a flow fails.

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

The Firefox preinstalled on the runner isn't used: tests run in the one `samurai browsers install` downloads (see [Install the browsers](/framework/run-tests/browsers/#install-the-browsers)).
