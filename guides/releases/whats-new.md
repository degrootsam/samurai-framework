---
title: "What's new"
description: "What each release added"
---

What each release added. Changes you have to act on are also in [Upgrade notes](/framework/releases/upgrade-notes/). Every change is in the [changelog](https://github.com/degrootsam/samurai-framework/blob/main/CHANGELOG.md).

## 0.25

- **Run in the SAMURAI cloud from CI:** `samurai cloud publish` and `samurai cloud run --env staging --publish --wait`, with a project API token. See [Run in the SAMURAI cloud](/framework/run-tests/ci/#run-in-the-samurai-cloud).
- **Fixtures made in the app:** `fixtures/<name>.fixture.json` files, on or off per environment. See [Fixtures made in the app](/framework/write-tests/fixtures/#fixtures-made-in-the-app).
  - `network` mocks, blocks or slows down requests, or replays a HAR file.
  - `auth` starts tests logged in, from a login test you recorded. Pick its login check while you record.
- **Check a fixture:** `samurai fixtures check <name>` tries one fixture on its own. See [Check a fixture](/framework/write-tests/fixtures/#check-a-fixture).
- **Fixture outputs in steps:** use `order.id` in a URL, a field or a check. See [Use a fixture's outputs in steps](/framework/write-tests/fixtures/#use-a-fixtures-outputs-in-steps).
- **Record with fixtures:** fixtures are set up before the recording starts.
- **Record with `webServer`:** the recorder starts your app when it isn't running yet. See [Web server](/framework/reference/configuration/#web-server).
- **Fixtures reach every test,** recorded ones too.
- **Save a session:** `context.storageState()` returns cookies and local storage for `use.storageState`.
- **Embedding:** list, rename and remove fixtures, and see what uses them. See [Fixtures from code](/framework/reference/embedding/#fixtures-from-code).
- **Fix:** tests inside `describe` blocks show and edit correctly in the app.
- **Where a cloud run goes:** without `--runs-on`, SAMURAI picks your company’s runners when one is online, otherwise its hosted runners when they can take the run. See [Run in the SAMURAI cloud](/framework/run-tests/ci/#run-in-the-samurai-cloud).
- **Fix:** a publish leaves out your `.gitignore`d files and package managers' caches, such as an npm cache in `.cache/npm`, and takes paths of any length. See [What a publish holds](/framework/run-tests/ci/#what-a-publish-holds).

## 0.24

- **DOM snapshots:** a failed test keeps its page as one HTML file you can open later, secrets masked. See [DOM snapshots](/framework/run-tests/reports/#dom-snapshots).
- **Every step in the result:** each step's status and time. See [Steps of a test](/framework/run-tests/reports/#steps-of-a-test).
- **Quarantine:** a test that fails now and then can run without failing the run. See [Quarantine](/framework/run-tests/parallel/#quarantine).
- **A step for some browsers:** wrap a step in `if (browserName === "chrome")`. See [Fixtures](/framework/write-tests/fixtures/#fixtures).
- **AI agent:** take over its browser and drive it yourself.
- **Explaining a failure** reports its token use.

## 0.23

- The package is now `@revektory/samurai-framework`. `samurai migrate` moves a project.
- **Shorter commands:** `samurai run login`, `samurai record login "signs in"`, `samurai generate "sign in"`, and a command asks for what you leave out. See [Command line](/framework/reference/cli/).
- **AI:** set its secrets and sites once, in [`ai` in the config](/framework/reference/cli/#ai-in-the-config).

## 0.22

- **AI:** the [MCP server](/framework/use-with-ai/mcp-server/) and the [AI agent](/framework/use-with-ai/agent/).
- **Recorder:** records checkboxes, radios and selects.

## 0.21

- **Inputs and outputs:** pass values between tests in a [flow](/framework/run-tests/flows/).
- **Flows** run once per browser.
- **Finding elements:** `nth`, `first`, `last`, `filter`, `and`, `or`, CSS in `locator()`, and strict mode. See [Find elements](/framework/write-tests/find/).

## 0.19

- **Checks:** `toBeHidden`, `toBeEnabled`, `toBeChecked`, `toHaveClass`, `toHaveCSS`, `toHaveURL` and `toHaveTitle`.

## 0.15

- **Retries:** run a failing test [again](/framework/run-tests/parallel/#retries).

## 0.14

- **Hooks:** `beforeEach`, `afterEach`, `beforeAll`, `afterAll`. See [Fixtures and hooks](/framework/write-tests/fixtures/#hooks).

## 0.13

- `test.skip`, `test.fixme` and `test.only`.

## 0.12

- **Parallel runs:** tests [run side by side](/framework/run-tests/parallel/).

## 0.10

- **Several browsers:** Firefox and Chrome.
