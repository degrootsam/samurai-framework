import { DEFAULT_PORT } from "../runner/run.js";

export const USAGE = `samurai: browser tests over WebDriver BiDi

Usage:
  samurai run [options]       Run the tests (the default command)
  samurai list [options]      List the tests without running them
  samurai record <spec>       Open a browser and record what you do into a spec file
  samurai plan "<goal>"       Let an AI agent explore a page and write a test plan (Markdown); it submits nothing
  samurai generate "<goal>"   Let an AI agent write a test into a spec file (needs ai, zod and a provider)
  samurai mcp [options]       Serve the project to an AI client (Claude Code, Cursor, ...) over MCP on
                              stdio: list and run tests, explore pages (needs @modelcontextprotocol/sdk, zod)
  samurai init [folder]       Scaffold a project: config, an example test, .env.example
  samurai migrate [folder]    Move a project from @itmetsam/samurai-framework to @revektory/samurai-framework
  samurai flow <command>      List, check and run the flows in ./flows (see below)
  samurai browsers [command]  List, install and remove the browsers SAMURAI launches

Options for run and list:
  --env <name>                Environment to run against (or SAMURAI_ENV)
  --file <spec>               Only this spec file; repeatable
  --grep <text>               Only tests whose full name contains the text
  --group <name>              Only the tests of this group of the config’s groups; repeat it for several
  --browser <name>            Run in this browser (firefox or chrome) instead of the config’s
                              browsers; repeat it for more than one
  --json                      Machine-readable output: JSON lines for run, one array for list

Options for run:
  --timeout <ms>              Time one test may take
  --expect-timeout <ms>       Time actions and assertions retry
  --headless, --no-headless   Run the browser without a window, or with one.
                              Default: the config’s use.headless, else headless when CI is set
  --port <n>                  Browser debugging port (default ${DEFAULT_PORT})
  --workers <n|n%>            Tests that run at the same time, each in a worker process: a number
                              from 1, or a share of the CPUs like 50%. Default: the config’s
                              workers (or SAMURAI_WORKERS), else half the CPUs
  --retries <n>               Run a failing test again up to n times, each with a fresh browser
                              (or SAMURAI_RETRIES; default 0)
  --shard <current/total>     Run one slice of the selected tests, to split a run over machines:
                              --shard=2/4 runs the second of four. Whole files (and serial
                              blocks) go to one shard; an empty shard succeeds

Options for record (also --env, --port, --json; always with a window):
  --browser <name>            Record in this browser (default: the first of the config’s browsers)
  --new <title>               Add a test with this title (creates the spec file if needed)
  --test <name|index>         Record into this test; not needed when the file has one
  --at <n>                    Insert from step n (default: after the last step)
  --url <url>                 Page to start on (default: the environment’s baseURL)
  Stop with Ctrl+C or by closing the browser window.

Options for plan (also --env, --browser, --port, --headless, --json and the model, limit and
origin options of generate below):
  --out <plan.md>             The plan file to write; written after every step. Without it: <plansDir>/<goal-slug>.plan.md
  --force                     Replace --out when it exists
  Planning asks before it sends a form (any request that is not a GET): answer "send" to allow that one
  request, anything else to decline. With no terminal to ask, nothing is sent and it goes under Open questions.

Options for generate (also --env, --browser, --port, --headless, --json):
  --file <spec>               The spec file to write into (required, once)
  --plan <plan.md>            A plan from samurai plan: the agent follows it and checks each step
  --new <title>               Add a test with this title (creates the file if needed)
  --test <name|index>         Write into this test; not needed when the file has one
  --continue-at <n>           With --test: replay the test’s first n steps, then add the agent’s after them
                              (0 = at the start); the later steps stay. Not with --new
  --url <url>                 Page to start on (default: the environment’s baseURL)
  --model <provider:name>     anthropic, openai or openai-compatible, for example
                              anthropic:claude-sonnet-4-5. Default: SAMURAI_AI_MODEL, then the
                              config’s ai.model. Keys: ANTHROPIC_API_KEY, OPENAI_API_KEY,
                              SAMURAI_AI_API_KEY. SAMURAI_AI_BASE_URL (required for openai-compatible)
                              and SAMURAI_AI_HEADERS (a JSON object) work for every provider
  --max-steps <n>             Most model calls in the run (default 40)
  --yes-origin <origin>       A site the agent may open without asking; repeatable
  --secret <NAME>             A secret the agent may type (it never sees the value); repeatable
  --secret-field <css>        A field whose value is never shown to the model; repeatable
  Questions are asked in the terminal; without one (or with --json) an unknown site is refused
  and any other question ends the run.

Options for mcp (also --env, --timeout, --expect-timeout, --port; the client picks the tests per call):
  --browser <name>            The browser open_browser starts (default: the first of the config’s browsers)
  --headless, --no-headless   The browser of open_browser without a window, or with one (default: with
                              one, as generate); run_tests follows the config unless one is given
  --yes-origin <origin>       A site the browser may open besides the environment’s baseURL; repeatable.
                              Any other site is refused: there is no one to ask
  --secret <NAME>             A secret use_secret may type (the client never sees the value); repeatable
  --secret-field <css>        A field whose value a snapshot never shows; repeatable
  Stdout is the protocol; logs go to stderr.

  -h, --help                  Show this help
  -v, --version               Show the version

Exit code: 0 when every test passed (generate, plan: the agent finished), 1 when a test failed (generate, plan: it ended at a limit, was stopped or failed), 2 for a usage or configuration error.

samurai flow:
  list                        The flows in ./flows
  check [<flow>...]           Check flows without running them
  run <flow>... | --all       Run flows; each writes result/flows/<id>.json
  Options for run: --env, --headless, --timeout, --expect-timeout, --port, --json, --allow-unsupported
  Run \`samurai flow\` alone for the details.

samurai browsers:
  list                        The pinned browsers and every build in the cache (the default)
  install [firefox|chrome|all]
                              Download the pinned builds (default: all)
  uninstall <name> [--build <id>] | --unused

Run it in the project folder, the one holding samurai.config.ts.
`;
