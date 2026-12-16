---
title: "Upgrade notes"
description: "What to change in your project when you update"
---

Updating? Read the notes from your version up to the newest. A version that isn't listed needs no changes.

## To 0.25

- A fixture that the config, an environment or a group attaches now reaches **every** test, including plain `test` ones. To keep one out, use `fixtures: { name: false }` in that test's `test.use()`.
- `*.fixture.json` files in `fixtures/` are now read as fixtures. Rename any that aren't, or set `fixturesDir`.

## To 0.24.0

Secrets typed by the AI only go into secret fields:

- With `samurai mcp`, add `--secret-field <css>` for each other field that takes a secret, such as an API key.
- With `samurai generate` and in the app, you're asked instead. See [Safety rules](/framework/use-with-ai/agent/#safety-rules).

## To 0.23.0

The package is now `@revektory/samurai-framework`. In the project folder run:

```sh
npx -p @revektory/samurai-framework samurai migrate
npm install
```

See [`samurai migrate`](/framework/reference/cli/#samurai-migrate-folder).

## To 0.21.0

Flows now run [once per browser](/framework/run-tests/flows/#browsers), so they take longer with several browsers.

If you run flows from code:

- `runFlowInProject` returns `{ status, runs }`, one run per browser. Each event has a `browser`, and a final `flow-done` event ends the run.
- In the flow report, `nodes`, `vars` and `error` moved into `runs[].summary`.
- Screenshot paths are relative to `outputDir`.
- `runFlowInProject({ browsers: ["firefox"] })` runs a flow in one browser.

## To 0.19.0

Nothing to change. Replace `expect(await page.url())` with `await expect(page).toHaveURL(...)` to get retries.

## To 0.18.0

`runFlowInProject({ outputDir })` puts each node's screenshots in its own folder.

## To 0.16.0

Tests inside a `describe` whose title is built in code can no longer be edited in the app.

## To 0.15

With `retries` above 0, a retried test emits `test-start` once per attempt and `test-end` once. Code that reads events should key a test by `file`, `name` and `browser`.

## To 0.13

- Results can now be `"skipped"`. Code that reads `status` must handle it.
- On CI, a committed `.only` now stops the run. Set `forbidOnly: false` to allow it.

## To 0.12

Tests now run in parallel, on half the CPUs. If your tests share data and start failing, set `workers: 1` (or `--workers 1`) and give each test its own data. See [Workers](/framework/run-tests/parallel/#workers).

## To 0.11

Error messages now read `name(): what is wrong`. Update code that matches on message text.

## To 0.10

Replace `browser: "x"` with `browsers: ["x"]` in `samurai.config.ts`. Screenshots now go in a folder per browser.

## To 0.6

SAMURAI no longer uses the Firefox on your computer. Run `samurai browsers install firefox` once per machine, or set `SAMURAI_FIREFOX_PATH`. For CI, see [In CI](/framework/run-tests/ci/).
