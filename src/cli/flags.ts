import { DEFAULT_PORT } from "../runner/run.js";

/** How a flag is read: one value, a value that may be repeated, or a switch */
type FlagKind = "value" | "list" | "switch";

interface FlagDefinition {
  /** How it is typed, in commander's notation */
  usage: string;
  kind: FlagKind;
  help: string;
}

/** Every flag of the command line. A command names the ones it uses (`COMMANDS`), with its own words where they differ */
export const FLAGS = {
  env: {
    usage: "-e, --env <name>",
    kind: "value",
    help: "environment to use (or SAMURAI_ENV)",
  },
  grep: {
    usage: "-g, --grep <text>",
    kind: "value",
    help: "only tests whose full name contains the text",
  },
  group: {
    usage: "--group <name>",
    kind: "list",
    help: "only the tests of this group of the config; repeatable",
  },
  browser: {
    usage: "-b, --browser <name>",
    kind: "list",
    help: "firefox or chrome, instead of the config’s browsers; repeatable",
  },
  file: {
    usage: "--file <spec>",
    kind: "list",
    help: "only this spec file, by its exact path; repeatable",
  },
  headless: {
    usage: "--headless",
    kind: "switch",
    help: "run the browser without a window (--no-headless: with one)",
  },
  workers: {
    usage: "-w, --workers <n|n%>",
    kind: "value",
    help: "tests that run at the same time (or SAMURAI_WORKERS; default half the CPUs)",
  },
  retries: {
    usage: "--retries <n>",
    kind: "value",
    help: "run a failing test again up to n times (or SAMURAI_RETRIES; default 0)",
  },
  "no-quarantine": {
    usage: "--no-quarantine",
    kind: "switch",
    help: "let failures of the tests in samurai.quarantine.json fail the run",
  },
  shard: {
    usage: "--shard <current/total>",
    kind: "value",
    help: "run one slice of the tests, such as 2/4, to split a run over machines",
  },
  timeout: {
    usage: "--timeout <ms>",
    kind: "value",
    help: "time one test may take",
  },
  "expect-timeout": {
    usage: "--expect-timeout <ms>",
    kind: "value",
    help: "time actions and assertions retry",
  },
  port: {
    usage: "--port <n>",
    kind: "value",
    help: `browser debugging port (default ${DEFAULT_PORT})`,
  },
  url: {
    usage: "-u, --url <url>",
    kind: "value",
    help: "page to start on (default: the environment’s baseURL)",
  },
  new: {
    usage: "--new <title>",
    kind: "value",
    help: "add a test with this title (creates the file if needed)",
  },
  test: {
    usage: "--test <name|index>",
    kind: "value",
    help: "write into this test; not needed when the file has one",
  },
  at: {
    usage: "--at <n>",
    kind: "value",
    help: "insert from step n (default: after the last step)",
  },
  "continue-at": {
    usage: "--continue-at <n>",
    kind: "value",
    help: "the same as --at",
  },
  plan: {
    usage: "--plan <plan.md>",
    kind: "value",
    help: "a plan from samurai plan to follow",
  },
  "ask-before-send": {
    usage: "--ask-before-send",
    kind: "switch",
    help: "hold every request that sends data (a form submit) until you allow it",
  },
  "no-verify": {
    usage: "--no-verify",
    kind: "switch",
    help: "do not run the test once it is written (it is run, and repaired when it fails)",
  },
  out: {
    usage: "--out <plan.md>",
    kind: "value",
    help: "the plan file to write (default: named after the goal, in plansDir)",
  },
  force: {
    usage: "--force",
    kind: "switch",
    help: "replace --out when it exists",
  },
  model: {
    usage: "--model <provider:name>",
    kind: "value",
    help: "anthropic, openai or openai-compatible (or SAMURAI_AI_MODEL, or ai.model in the config)",
  },
  "max-steps": {
    usage: "--max-steps <n>",
    kind: "value",
    help: "most model calls in the run (default 40)",
  },
  "yes-origin": {
    usage: "--yes-origin <origin>",
    kind: "list",
    help: "a site that may be opened without asking, besides ai.origins of the config; repeatable",
  },
  secret: {
    usage: "--secret <NAME>",
    kind: "list",
    help: "a secret that may be typed, besides ai.secrets of the config; its value is never shown; repeatable",
  },
  "secret-site": {
    usage: "--secret-site <NAME=site>",
    kind: "list",
    help: "a site the secret is typed on without asking, besides ai.secretSites of the config (default: the environment's baseURL); repeatable",
  },
  "secret-field": {
    usage: "--secret-field <css>",
    kind: "list",
    help: "a field whose value is never shown to the model; repeatable",
  },
  pictures: {
    usage: "--pictures",
    kind: "switch",
    help: "let the agent look at pictures of the page (the model must take images; a picture can show what text masking hides)",
  },
  all: { usage: "--all", kind: "switch", help: "run every flow in ./flows" },
  "allow-unsupported": {
    usage: "--allow-unsupported",
    kind: "switch",
    help: "skip nodes whose kind has no handler instead of refusing the flow",
  },
  build: {
    usage: "--build <id>",
    kind: "value",
    help: "uninstall this build instead of the pinned one",
  },
  unused: {
    usage: "--unused",
    kind: "switch",
    help: "uninstall every build this framework version doesn’t pin",
  },
  yes: {
    usage: "-y, --yes",
    kind: "switch",
    help: "install everything and run the example, without asking",
  },
  "runs-on": {
    usage: "--runs-on <hosted|company>",
    kind: "value",
    help: "Where the run goes. Without it, SAMURAI picks: your company’s runners when one is online, otherwise SAMURAI’s hosted runners when they can take the run.",
  },
  publish: {
    usage: "--publish",
    kind: "switch",
    help: "publish the tests from this folder first, then run that version",
  },
  wait: {
    usage: "--wait",
    kind: "switch",
    help: "follow the run until it ends, and exit with its result",
  },
  commit: {
    usage: "--commit <sha>",
    kind: "value",
    help: "the commit to show with it (default: the CI’s own)",
  },
  ref: {
    usage: "--ref <name>",
    kind: "value",
    help: "the branch or tag to show with it (default: the CI’s own)",
  },
  "ci-url": {
    usage: "--ci-url <url>",
    kind: "value",
    help: "the CI job’s page to link to (default: the CI’s own)",
  },
  json: { usage: "--json", kind: "switch", help: "machine-readable output" },
  "no-input": {
    usage: "--no-input",
    kind: "switch",
    help: "never ask a question (or SAMURAI_NO_INPUT=1)",
  },
} as const satisfies Record<string, FlagDefinition>;

export type FlagName = keyof typeof FLAGS;

type ValueOf<Kind extends FlagKind> = Kind extends "value"
  ? string
  : Kind extends "list"
    ? string[]
    : boolean;

/** The flag values of a command line */
export type CommandValues = {
  [Name in FlagName]?: ValueOf<(typeof FLAGS)[Name]["kind"]>;
};
