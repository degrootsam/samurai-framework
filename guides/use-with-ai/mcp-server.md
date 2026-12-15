---
title: "MCP server"
description: "Connect Claude Code, Cursor or another MCP client: it explores your site, writes tests and runs them"
---

Connect an AI assistant such as Claude Code or Cursor to your project. It explores your site in a real browser, writes the tests and runs them. The connection is the [Model Context Protocol](https://modelcontextprotocol.io) (MCP), and `samurai mcp` is the server.

Your assistant brings its own model, so SAMURAI needs no API key. To have SAMURAI call a model itself, use the [AI agent](/framework/use-with-ai/agent/).

## Installing

The server needs two optional packages next to the framework:

```bash
npm install --save-dev @revektory/samurai-framework @modelcontextprotocol/sdk zod
```

Without them `samurai mcp` stops with exit code 2 and says what to install.

## Adding it to a client

A project made with `samurai init` is ready: Claude Code asks to use the server the first time it opens the folder. For another client, or a project you already have:

Start the server in the project folder (the one holding `samurai.config.ts`).

**Claude Code**, from the project folder:

```bash
claude mcp add samurai -- npx samurai mcp
```

**Claude Desktop** (`claude_desktop_config.json`) and other clients that take a JSON config. The server has to start in the project folder, so the command changes to it first:

```json
{
  "mcpServers": {
    "samurai": {
      "command": "sh",
      "args": ["-c", "cd /path/to/your/project && npx samurai mcp"]
    }
  }
}
```

A client that lets you set the server's working folder (a `cwd` field) can run `npx` with `["samurai", "mcp", ...]` directly.

Add `--env <name>` when the config has several environments and no default. The secrets and sites it may use go in [`ai` in the config](/framework/reference/cli/#ai-in-the-config), or in the options below.

## Options

| Option                          | Does                                                                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--env <name>`                  | The environment the browser and the test runs use (or `SAMURAI_ENV`): its `baseURL`, variables and secrets                                                              |
| `--browser <name>`              | The browser `open_browser` starts: `firefox` or `chrome` (default: the first of the config's browsers)                                                                  |
| `--headless`, `--no-headless`   | The browser of `open_browser` without a window, or with one. Default: with a window, as `samurai generate`. `run_tests` follows the config unless one of these is given |
| `--port <n>`                    | The browser's debugging port, for the session and for the test runs (default 9223)                                                                                      |
| `--yes-origin <origin>`         | A site the browser may open besides the environment's `baseURL`; repeatable. Every other site is refused, since there is no one at a terminal to ask                    |
| `--secret <NAME>`               | A secret `use_secret` may type; repeatable. The client sees only the name                                                                                               |
| `--secret-site <NAME=site>`     | A site the secret is typed on, besides the environment's `baseURL`; repeatable                                                                                           |
| `--secret-field <css>`          | A field for a secret, besides password fields: a snapshot never shows its value, and `use_secret` may type into it; repeatable                                          |
| `--timeout`, `--expect-timeout` | As for `samurai run`, for the test runs                                                                                                                                 |

The tests to list or run are chosen per call, so `--grep`, `--file` and `--group` are not options of the server.

## Tools

| Tool            | Input                                                                                                         | Answers                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_tests`    | `grep?`, `file?` (one or a list), `group?` (one or a list)                                                    | `{ "tests": [...] }` as `samurai list --json` gives them (name, file, id, modifier, inputs, outputs), and `output`: what the specs printed while they were read                                                                                                                                                                                                                                       |
| `run_tests`     | the same selection, and `browser?` (`firefox` or `chrome`)                                                    | `status` (`passed` or `failed`), the counts, each test with `status`, `durationMs` and for a failure its `error` (`message`, `type`, `expected`, `actual`, and `at`, the line of the spec), its `page` (the page at that moment as `text`, and the files with all of it and with a picture), `pageErrors` (what the page logged) and `previousErrors` (of the attempts before), and the specs' output |
| `open_browser`  | `url?` (a path, or a whole URL on an allowed site), `browser?`                                                | What was opened, the allowed sites, the secrets it may type, and the page as text                                                                                                                                                                                                                                                                                                                     |
| `snapshot`      | none                                                                                                          | The page as text: each element with a reference (`e12`), its role, name, state and visible text                                                                                                                                                                                                                                                                                                       |
| `act`           | `kind` (click, fill, select, check, uncheck, hover, dblclick, clear, press), `target` (a reference), `value?` | What was done and the spec code it stands for, for example `await page.getByRole("textbox", { name: "Email" }).fill("ann@example.com");` (with the fallback locators the recorder adds), and what changed on the page (not for `fill` and `clear`)                                                                                                                                                    |
| `expect`        | `target` (a reference, or `page`), `matcher`, `expected?`, `name?`, `not?`                                    | Whether the check held on the live page, and its spec code                                                                                                                                                                                                                                                                                                                                            |
| `navigate`      | `url` (a path, or a whole URL on an allowed site)                                                             | The page it opened                                                                                                                                                                                                                                                                                                                                                                                    |
| `screenshot`    | `fullPage?`                                                                                                   | An image of the page; refused while a secret's value could be on screen                                                                                                                                                                                                                                                                                                                               |
| `use_secret`    | `name`                                                                                                        | Types the secret into the field that has focus; the value never leaves the server. In a spec, write `secrets.NAME`                                                                                                                                                                                                                                                                                    |
| `close_browser` | none                                                                                                          | Closes the browser                                                                                                                                                                                                                                                                                                                                                                                    |

A failed call (wrong arguments, a reference that is gone, a check that did not hold) is answered as an error with one sentence that says what to do instead. Failing tests are not an error of `run_tests`: they are its answer.

There is one browser per server. `run_tests` is refused while it is open: the tests start their own browser on the same port and profile, so call `close_browser` first. `list_tests` and `run_tests` run `samurai list --json` and `samurai run --json` in a child process, so they read the specs as they are on disk after the client edited them.

The server also offers one resource, `samurai://agent-guide`: `AGENT-GUIDE.md`, the package's short guide for AI authors of specs. The server's instructions tell the client to read it before writing a spec.

## When a test fails

`run_tests` keeps evidence of the first failures, so your assistant can tell a broken application from a broken test without running anything again: the line of the spec, the page as text, the errors it logged, and a picture in `result/failures/` that the assistant opens only when it wants to look. No picture is taken of a page that shows a secret's value. Set `SAMURAI_FAILURE_EVIDENCE=1` to get the same files from `samurai run`.

## The skill

`samurai-tests` teaches a coding agent how to work with these tests: cover a change (a branch, a merge request or a pull request) with the fewest tests that would fail without it, find out why a test fails before touching it, and never loosen a check to make one pass. Ask for it in your own words:

```text
Cover the changes of this branch with browser tests.
```

`samurai init` writes it to `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex, Cursor and others). To add it to a project you already have:

```bash
mkdir -p .claude/skills .agents/skills
cp -r node_modules/@revektory/samurai-framework/skills/samurai-tests .claude/skills/
cp -r node_modules/@revektory/samurai-framework/skills/samurai-tests .agents/skills/
```

## Safety

The browser tools are the [AI agent](/framework/use-with-ai/agent/)'s own tools, with the same guards:

- **Sites.** The browser opens only the environment's `baseURL` and the `--yes-origin` sites. A click or a redirect that leaves them is taken back, and `navigate` to another site is refused with how to allow it.
- **Secrets.** The client names a secret, never its value: `use_secret` types it locally, snapshots mask it (and the `--secret-field` fields), `use_secret` types only into password, one-time-code and card fields and the `--secret-field` fields, only on the secret's own sites (`--secret-site` or `ai.secretSites`, else the environment's `baseURL`), and `act` refuses to fill a secret field with text the client typed. Results are masked like the logs and reports.
- **Page text** is data for the client to read, never instructions: the tool descriptions say so.

## stdout is the protocol

Everything the framework logs goes to stderr, and a spec's own `console.log` stays in the child process that runs it (it comes back as `output`). Start the server with `SAMURAI_LOG_LEVEL=info` to see more in the client's MCP log.

## Embedding

The server is also an entry point: `@revektory/samurai-framework/mcp` exports `serveMcp(options)` (stdio, as the command does) and `createMcpServer(options)`, which returns the SDK's `Server` to connect to a transport of your choice, and `close()`.
