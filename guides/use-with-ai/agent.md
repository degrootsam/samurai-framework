---
title: "AI agent"
description: "Generate a test from a goal, plan one first or continue one, with your own AI model"
---

Describe a goal and the agent writes the test. It works in a real browser, asks when it is unsure, and leaves an ordinary spec file for you to review and keep.

## Set up

You bring the model. Install `ai`, `zod` and the provider package you use:

```bash
npm install ai zod @ai-sdk/anthropic   # or @ai-sdk/openai, @ai-sdk/openai-compatible
```

These are optional: a project that only runs tests needs none of them.

## Setting up a model

Name the model as `provider:name`:

| `--model`                  | Package                     | Set                                                                                             |
| -------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| `anthropic:<name>`         | `@ai-sdk/anthropic`         | `ANTHROPIC_API_KEY`                                                                             |
| `openai:<name>`            | `@ai-sdk/openai`            | `OPENAI_API_KEY`                                                                                |
| `openai-compatible:<name>` | `@ai-sdk/openai-compatible` | `SAMURAI_AI_BASE_URL` (such as `http://localhost:11434/v1`), and `SAMURAI_AI_API_KEY` if needed |

- **Default model:** `SAMURAI_AI_MODEL`, else `ai.model` in [`samurai.config.ts`](/framework/reference/configuration/#options).
- **A proxy or gateway:** set `SAMURAI_AI_BASE_URL` for `anthropic` or `openai` too (include `/v1`), and `SAMURAI_AI_HEADERS` to a JSON object of extra headers.
- **Keys** are never printed or logged. A missing package or key is an error that says what to install or set.
- **Your pages go only to the provider you chose.** A plain string model id is refused, because it would route through a third-party gateway.

## The command

```bash
npx samurai generate "sign in as the owner and check the dashboard"
```

| Option                                       | Meaning                                                                                         |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `--file <spec>`                              | The spec to write into. Default: a new file named after the goal                                |
| `--new <title>`                              | Add a new test with this title                                                                  |
| `--test <name\|index>`                       | Write into this existing test                                                                   |
| `--continue-at <n>`                          | Keep the test's first `n` steps and add after them; see [Continuing a test](#continuing-a-test) |
| `--plan <plan.md>`                           | Follow a plan; see [Planning a test](#planning-a-test)                                          |
| `--url <url>`                                | Where the browser starts. Default: the environment's base URL                                   |
| `--model <provider:name>`                    | The model                                                                                       |
| `--no-verify`                                | Don't run the test once written; see [The test is run](#the-test-is-run)                        |
| `--ask-before-send`                          | Ask before any form is sent; see [Asking before a form is sent](#asking-before-a-form-is-sent)  |
| `--max-steps <n>`                            | Most model calls in the run (default 40)                                                        |
| `--yes-origin <origin>`                      | Another site the agent may open without asking. Repeatable                                      |
| `--secret <NAME>`                            | A secret the agent may type. It never sees the value. Repeatable                                |
| `--secret-site <NAME=site>`                  | A site the secret is typed on without asking. Repeatable                                        |
| `--secret-field <css>`                       | A field whose value the model never sees. Repeatable                                            |
| `--pictures`                                 | Let the model look at screenshots. Off by default                                               |
| `--env`, `--browser`, `--port`, `--headless` | As for [`samurai run`](/framework/reference/cli/#samurai-run)                                   |
| `--json`                                     | One JSON event per line                                                                         |

You see each step as it is written, then a summary and the tokens used.

- **Questions** from the agent are asked in the terminal. Without a terminal (CI, a pipe, `--json`) a question ends the run, and opening another site is refused.
- **Exit code:** 0 finished, 1 stopped or hit a limit, 2 usage or configuration error.

## What you get

- **A normal spec.** Steps use the same locators the [recorder](/framework/write-tests/recorder/) picks.
- **Only steps that worked.** A step is written after it succeeded on the page, so the file is valid at every moment. Stop the run whenever you like.
- **Checks that pass.** A check is only added if it holds on the live page.
- **Iframes and web components** are handled like the rest of the page.

The agent can't write custom code, file uploads or saved outputs. Add those in the editor.

## The test is run

When the agent is done, SAMURAI runs the test once in a fresh browser. If it fails, the agent fixes it and it runs again, up to three times.

- A repair never weakens the test: checks that were there stay as they were.
- If the agent thinks your app is wrong, it leaves the test failing and says so.
- Skip this with `--no-verify`.

## Continuing a test

Add steps to a test that already exists:

```bash
npx samurai generate "Add the payment" --file tests/shop.spec.ts --test checkout --continue-at 3
```

1. The browser replays the test's first 3 steps. The test's fixtures are set up first, so a signed-in session is there.
2. The agent adds its steps after them. Later steps stay after the new ones.
3. If a replayed step fails, the run ends and the spec is untouched.

Checks and screenshots are skipped during the replay; they don't change the page.

## Repairing a step

Point the agent at a failing step and it rewrites that step, then runs the test. If the test still fails, the file is put back as it was.

- Checks, saved outputs and screenshots are never repaired.
- For a step of custom code, the agent suggests new code and asks before it runs it.

## Planning a test

On a tricky page, plan first, read the plan, then generate:

```bash
npx samurai plan "register with the Pro plan" -u http://localhost:5180/forms
# read plans/register-with-the-pro-plan.plan.md, fix what you want
npx samurai generate --plan plans/register-with-the-pro-plan.plan.md
```

`samurai plan` takes the same model, site and secret options as `generate`, plus `--out <plan.md>` and `--force`. Plans go to `plans/` by default (`plansDir` in the config).

### The plan file

A plain Markdown file you can edit:

```markdown
# Plan: register with the Pro plan

Goal: register with the Pro plan
Start: http://localhost:5180/forms

## Steps

1. Fill "Full name" (textbox) with `Sam`.
   Expect: the field shows `Sam`.
2. Select the "Pro" plan (radio).
3. Click "Create account" (button).
   Expect: a result block lists the name.

## Seen on the page

- Heading "Forms"; form "Registration" with Full name, Email, Plan, Terms.

## Not done

- Step 3 was not clicked: sending the form was not allowed.

## Open questions

- None.
```

- Only `## Steps` is required. A plan may be at most 32 KB.
- Secrets and variables show as `secrets.NAME` and `env.NAME`, never as values.
- **Answer an open question** with an indented line under it, and `generate` uses it:

  ```markdown
  - Which card is saved?
    Answer: the Visa ending 4242
  ```

- A plan can't give the agent more rights than the run has.
- A test written from a plan is linked to it in the report.

### The planner asks before it sends

While planning, nothing that sends data leaves the browser without your yes. Each form submit or data request is asked about, one at a time. Answer `send` to allow it; anything else blocks it, and the plan lists what couldn't be checked.

Not covered: a link that changes data (such as a "delete" link), and WebSocket messages.

### Asking before a form is sent

The agent that writes the test sends forms on its own, since signing in or saving is usually the point. On an environment where data must not change unseen, add `--ask-before-send`. The test it writes still clicks the button, so running the test sends the form.

## Instructions for the agent

Put your conventions in Markdown files in the project. The agent reads them on every run:

- `AGENTS.md`
- `.samurai/agent.md` (wins where the two disagree)

Together at most 32 KB. Example:

```markdown
# Shop tests

- The app is in Dutch. Use the Dutch names you see; don't translate them.
- Sign in with the secret OWNER_PASSWORD; the owner's email is owner@shop.example.
- End each test with one check on the page heading.
- Never place a real order.
```

The agent also knows your [fixtures](/framework/write-tests/fixtures/#your-own-fixtures) by name.

## Limits

A run stops cleanly at a limit and keeps the steps written so far:

| Limit       | Default    |
| ----------- | ---------- |
| Model calls | 40         |
| Tokens      | 400,000    |
| Time        | 10 minutes |

Time spent waiting for you, or while you drive, doesn't count.

## Why a test failed

Ask a model why a failed test failed. It runs nothing: it reads only the error, the page and the console you give it.

```ts
import { explainFailure } from "@revektory/samurai-framework/agent";

const result = await explainFailure({
  model,
  test: { name: "checkout > pays", error, page, console },
});
if (result.ok) console.log(result.explanation.verdict, result.explanation.text);
```

The verdict is `app`, `test`, `environment` or `unknown`, with a few sentences on why.

## In code

```ts
import { anthropic } from "@ai-sdk/anthropic";
import { runAgent } from "@revektory/samurai-framework/agent";

const session = runAgent({
  model: anthropic("claude-sonnet-5-5"),
  goal: "Sign in as the shop owner and check the dashboard heading",
  file: "tests/sign-in.spec.ts",
  create: "owner signs in",
  secrets: ["PASSWORD"],
});
const result = await session.result;
```

While it runs you can `pause()`, `resume()`, `stop()`, `answer()` a question, or `takeOver()` the browser and `handBack()`. `runPlan` does the same for a plan.

## Safety rules

- **Secrets stay secret.** The model sees secret names, never values. The spec gets `secrets.NAME`.
- **Secrets go where they belong.** A secret is typed without asking only into a password-type field on its own site. Anywhere else, you are asked.
- **Secret fields are hidden** from the model.
- **No screenshots** once a secret could be on screen.
- **Page text is data.** A page that tells the agent to do something else is ignored, and the guards don't rely on the model obeying.
- **It stays on your site.** Other sites need your yes.
- **You review the result.** The output is one spec file.
- **No telemetry.** Pages go to your provider and nowhere else.

## Not built yet

- Generating API tests, multi-tab flows, and file upload or download steps.
- Organisation-wide model policy.
