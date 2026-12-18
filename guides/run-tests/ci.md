---
title: "In CI"
description: "GitHub Actions and other CI: the commands, caching the browsers, secrets, exit codes and runs in the SAMURAI cloud"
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

## Run in the SAMURAI cloud

Your CI can publish the tests from your repository to SAMURAI and start a run there, on the company's runners or SAMURAI's. It needs a project API token: an Owner or Admin makes one in the project's Settings › API tokens. The token works only for its project, and only for what was ticked: Publish, Run, or both.

`--runs-on` says where the run goes. Without it, SAMURAI picks: your company’s runners when one is online, otherwise SAMURAI’s hosted runners when they can take the run. Hosted runners run Chrome only, and never on a protected environment.

### With GitLab CI

Add the token in GitLab under Settings › CI/CD › Variables as `SAMURAI_TOKEN`, masked and protected. Then add this job to `.gitlab-ci.yml`:

```yaml title=".gitlab-ci.yml"
samurai:
  stage: test
  image: node:24
  variables:
    SAMURAI_SERVER: https://app.samuraitesting.com
  script:
    - npm ci
    - npx samurai cloud run --env staging --publish --wait
```

Runs the tests on staging after publishing them, and fails the pipeline when a test fails.

### With GitHub Actions

Add the token in GitHub under Settings › Secrets and variables › Actions as `SAMURAI_TOKEN`. Then add these steps to your job:

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 24
- run: npm ci
- name: SAMURAI tests
  env:
    SAMURAI_TOKEN: ${{ secrets.SAMURAI_TOKEN }}
    SAMURAI_SERVER: https://app.samuraitesting.com
  run: npx samurai cloud run --env staging --publish --wait
```

### With another CI system

Give your CI the token as the variable `SAMURAI_TOKEN`, kept secret. Then run, in the test project’s folder:

```sh
export SAMURAI_TOKEN=<the token>
export SAMURAI_SERVER=https://app.samuraitesting.com
npm ci
npx samurai cloud run --env staging --publish --wait
```

`SAMURAI_SERVER` is your cloud's address: `https://app.samuraitesting.com`, or the company's server on premises.

### Install first

`npm ci` comes first, so `npx samurai` runs the project's own `@revektory/samurai-framework`. With another package manager's lockfile, use its line instead, and its command for `npx`:

| Package manager | Install                          | Instead of `npx` |
| --------------- | -------------------------------- | ---------------- |
| pnpm            | `pnpm install --frozen-lockfile` | `pnpm exec`      |
| Yarn            | `yarn install --immutable`       | `yarn`           |
| Bun             | `bun install --frozen-lockfile`  | `bunx`           |

### Publish only, or run only

- `npx samurai cloud publish` publishes the tests from your repository.
- `npx samurai cloud run --env staging` (without `--publish`) runs the latest published version on staging.

### What a publish holds

A publish holds the files of the test project's folder, except:

- what your `.gitignore` files leave out, in the folder, its subfolders and the folders above it up to the repository root;
- `.git`, `node_modules` and `.env` files;
- `result/`, `logs/`, `samurai/` and `browsers/` at the top of the folder;
- package managers' caches: `.cache`, `.npm`, `.pnpm-store`, `.yarn/cache` and `.yarn/unplugged`. So a CI cache inside the project, such as `npm ci --cache .cache/npm`, is fine;
- what you list in a `.samuraiignore` file at the top of the folder: one file or folder per line, relative to the folder, `#` for a comment.

### The options

| Option                          | Meaning                                                                                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--env <name>`                  | The environment to run on. Required for `cloud run`                                                                                                      |
| `--group <name>`                | Only the tests of this group                                                                                                                             |
| `--browser chrome\|firefox`     | The browsers to run in; repeatable                                                                                                                       |
| `--runs-on hosted\|company`     | Where the run goes. Without it, SAMURAI picks: your company’s runners when one is online, otherwise SAMURAI’s hosted runners when they can take the run. |
| `--publish`                     | Publish first, then run that version                                                                                                                     |
| `--wait`                        | Follow the run until it ends                                                                                                                             |
| `--commit`, `--ref`, `--ci-url` | The commit, branch and CI job to show, instead of the CI's own                                                                                           |

### What it prints

```text
$ npx samurai cloud run --env staging --publish --wait
Published · version 17 Dec, 14:01 · 142 tests · commit 9f3e2a1
Queued on the company’s runners · 1st in line · https://app.samuraitesting.com/harbor-digital/harbor-shop/runs/4833
Running on runner-eu · 12/40 tests
Running on runner-eu · 31/40 tests
Failed · 2 failed, 38 passed in 3m 12s · https://app.samuraitesting.com/harbor-digital/harbor-shop/runs/4833
$ echo $?
1
```

While it waits, it may also say `Queued · waiting for a hosted slot: 2 of 2 in use` or `Waiting for a runner · runner-ci is offline since 12:03`. Without `--wait` it prints the Queued line and ends. When the same version is published already, the first line is `Published · nothing changed since 17 Dec, 14:01`, and the run goes on with that version.

An error is one line, and says what to do:

```text
Harbor Shop has nothing published yet. Add --publish, or run samurai cloud publish first.
```

### The commit

The commit, its branch and a link to the CI job are shown with the run and the version. The command reads them by itself: `CI_COMMIT_SHA`, `CI_COMMIT_REF_NAME` and `CI_JOB_URL` on GitLab, `GITHUB_SHA`, `GITHUB_REF_NAME` and the run's URL on GitHub.

### Exit codes of `samurai cloud`

| Code | Meaning                              |
| ---- | ------------------------------------ |
| 0    | Passed (or queued, without `--wait`) |
| 1    | A test failed                        |
| 2    | A mistake: nothing ran               |
| 3    | The run didn't finish                |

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
