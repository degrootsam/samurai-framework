---
title: "MCP server"
description: "Connect Claude Code, Cursor or another MCP client: it explores your site, writes tests and runs them"
---

Connect an AI assistant such as Claude Code or Cursor to your project. It explores your site in a real browser, writes the tests and runs them.

Your assistant brings its own model, so SAMURAI needs no API key. To have SAMURAI call a model itself, use the [AI agent](/framework/use-with-ai/agent/).

## Installing

```bash
npm install --save-dev @revektory/samurai-framework @modelcontextprotocol/sdk zod
```

## Adding it to a client

A project made with `samurai init` is ready: Claude Code offers the server the first time it opens the folder.

Otherwise, the server must start in the project folder (the one with `samurai.config.ts`).

**Claude Code**, from the project folder:

```bash
claude mcp add samurai -- npx samurai mcp
```

**Claude Desktop** and other clients with a JSON config:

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

If your client has a working-folder (`cwd`) setting, run `npx samurai mcp` directly.

Add `--env <name>` when the config has several environments and no default. Secrets and allowed sites go in [`ai` in the config](/framework/reference/cli/#ai-in-the-config) or in the options below.

## Options

| Option                          | Does                                                                       |
| ------------------------------- | -------------------------------------------------------------------------- |
| `--env <name>`                  | The environment to use (or `SAMURAI_ENV`)                                  |
| `--browser <name>`              | `firefox` or `chrome`. Default: the config's first browser                 |
| `--headless`, `--no-headless`   | Open the browser without or with a window. Default: with a window          |
| `--port <n>`                    | The browser's debugging port (default 9223)                                |
| `--yes-origin <origin>`         | Another site the browser may open. Repeatable. Every other site is refused |
| `--secret <NAME>`               | A secret the assistant may type. It sees only the name. Repeatable         |
| `--secret-site <NAME=site>`     | A site the secret is typed on, besides the base URL. Repeatable            |
| `--secret-field <css>`          | Another field to treat as secret. Repeatable                               |
| `--timeout`, `--expect-timeout` | As for `samurai run`                                                       |

## What the assistant can do

| Tool            | Does                                                              |
| --------------- | ----------------------------------------------------------------- |
| `list_tests`    | Lists your tests, filtered by name, file or group                 |
| `run_tests`     | Runs tests and returns the results, with evidence for failures    |
| `open_browser`  | Opens the browser on your site                                    |
| `snapshot`      | Reads the page                                                    |
| `act`           | Clicks, fills, selects and more, and returns the spec code for it |
| `expect`        | Checks something on the page, and returns the spec code           |
| `navigate`      | Opens a page                                                      |
| `screenshot`    | Takes a picture of the page                                       |
| `use_secret`    | Types a secret into the focused field                             |
| `close_browser` | Closes the browser                                                |

- One browser at a time. Close it before `run_tests`.
- `run_tests` reads the specs as they are on disk, so it sees the assistant's edits.

## When a test fails

`run_tests` returns what your assistant needs to tell a broken app from a broken test, without running again:

- the line of the spec that failed;
- the page at that moment, as text;
- the errors the page logged;
- a screenshot in `result/failures/` (none if a secret was on screen).

Set `SAMURAI_FAILURE_EVIDENCE=1` to get the same files from `samurai run`.

## The skill

The `samurai-tests` skill teaches a coding agent to:

- cover a change (a branch or pull request) with the fewest tests that would catch it;
- find out why a test fails before touching it;
- never loosen a check to make a test pass.

Ask in your own words:

```text
Cover the changes of this branch with browser tests.
```

`samurai init` adds it to `.claude/skills/` and `.agents/skills/`. For an existing project:

```bash
mkdir -p .claude/skills .agents/skills
cp -r node_modules/@revektory/samurai-framework/skills/samurai-tests .claude/skills/
cp -r node_modules/@revektory/samurai-framework/skills/samurai-tests .agents/skills/
```

## Safety

The same guards as the [AI agent](/framework/use-with-ai/agent/#safety-rules):

- **Sites.** Only the base URL and your `--yes-origin` sites. Leaving them is undone.
- **Secrets.** The assistant names a secret, never sees its value. It is typed only into secret fields on the secret's own sites.
- **Page text** is data, never instructions.

## Logs

Logs go to stderr. Set `SAMURAI_LOG_LEVEL=info` to see more in your client's MCP log.

## In code

`@revektory/samurai-framework/mcp` exports `serveMcp(options)` and `createMcpServer(options)` to run the server from your own code.
