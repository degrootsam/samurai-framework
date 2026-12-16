import { readFile } from "node:fs/promises";
import path from "node:path";
import type Page from "../browser/page.js";
import { peekRunSettings } from "../config/run-settings.js";
import type { FulfillOptions, Route } from "../network/route.js";
import type { FixtureDef } from "./fixture-defs.js";
import { countNetworkRule, summarizeFixture } from "./fixture-check-sink.js";
import { optionsIn, type FixtureFile } from "./fixture-files.js";
import { replayHar } from "./fixture-har.js";

/** One mock of a `network` fixture, applied through `page.route` in the order listed */
interface NetworkRule {
  url: string;
  action: "fulfill" | "abort" | "delay";
  status?: number;
  json?: unknown;
  /** A file to answer with, relative to the fixture file's folder */
  bodyFile?: string;
  headers?: Record<string, string>;
  /** How long `delay` holds the request before it goes on. @default 1000 */
  delayMs?: number;
}

const ACTIONS = new Set(["fulfill", "abort", "delay"]);
const RULE_KEYS = new Set([
  "url",
  "action",
  "status",
  "json",
  "bodyFile",
  "headers",
  "delayMs",
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A `network` fixture that replays a HAR file instead of rules */
export interface HarReplay {
  /** The HAR file, relative to the fixture file's folder */
  har: string;
  /** What a request that is not in the file gets. @default "abort" */
  notFound: "abort" | "continue";
}

/** What a `network` fixture does: its rules, or the HAR file it replays */
export type NetworkOptions = { rules: NetworkRule[] } | HarReplay;

const OPTION_KEYS = new Set(["rules", "har", "notFound"]);

/** A `network` fixture's options; throws `<name>.fixture.json: options...` for options it cannot apply */
export function networkOptions(
  fixture: FixtureFile,
  options: Record<string, unknown>,
): NetworkOptions {
  const fail = (problem: string): never => {
    throw new Error(`${path.basename(fixture.file)}: ${problem}`);
  };
  for (const key of Object.keys(options))
    if (!OPTION_KEYS.has(key)) fail(`options: unknown key "${key}"`);
  if (options.har === undefined) {
    if (options.notFound !== undefined)
      fail("options.notFound only goes with options.har");
    return { rules: networkRules(options.rules, fail) };
  }
  if (options.rules !== undefined) fail("options: give rules or har, not both");
  if (typeof options.har !== "string" || options.har === "")
    fail("options.har must be the path of a HAR file");
  const notFound = options.notFound ?? "abort";
  if (notFound !== "abort" && notFound !== "continue")
    fail('options.notFound must be "abort" or "continue"');
  return {
    har: options.har as string,
    notFound: notFound as HarReplay["notFound"],
  };
}

/** The rules of a `network` fixture's options, checked */
function networkRules(
  rules: unknown = [],
  fail: (problem: string) => never,
): NetworkRule[] {
  if (!Array.isArray(rules)) return fail("options.rules must be a list");
  return rules.map((rule: unknown, index): NetworkRule => {
    const at = `options.rules[${index}]`;
    if (!isObject(rule)) return fail(`${at} must be an object`);
    for (const key of Object.keys(rule))
      if (!RULE_KEYS.has(key)) fail(`${at}: unknown key "${key}"`);
    if (typeof rule.url !== "string" || rule.url === "")
      fail(`${at}.url must be a URL pattern`);
    if (typeof rule.action !== "string" || !ACTIONS.has(rule.action))
      fail(`${at}.action must be fulfill, abort or delay`);
    if (rule.status !== undefined && !Number.isInteger(rule.status))
      fail(`${at}.status must be a whole number`);
    if (rule.json !== undefined && rule.bodyFile !== undefined)
      fail(`${at}: give json or bodyFile, not both`);
    if (rule.bodyFile !== undefined && typeof rule.bodyFile !== "string")
      fail(`${at}.bodyFile must be a path`);
    if (
      rule.headers !== undefined &&
      (!isObject(rule.headers) ||
        Object.values(rule.headers).some((v) => typeof v !== "string"))
    )
      fail(`${at}.headers must map names to text`);
    if (
      rule.delayMs !== undefined &&
      (typeof rule.delayMs !== "number" || rule.delayMs < 0)
    )
      fail(`${at}.delayMs must be a number of milliseconds`);
    return rule as unknown as NetworkRule;
  });
}

/** What `route` does for `rule` */
async function answer(
  route: Route,
  rule: NetworkRule,
  dir: string,
): Promise<void> {
  countNetworkRule(rule.action);
  if (rule.action === "abort") return route.abort();
  if (rule.action === "delay") {
    await new Promise((resolve) => setTimeout(resolve, rule.delayMs ?? 1000));
    return route.continue();
  }
  const options: FulfillOptions = {
    ...(rule.status !== undefined && { status: rule.status }),
    ...(rule.headers && { headers: rule.headers }),
    ...(rule.json !== undefined && { json: rule.json }),
  };
  if (rule.bodyFile !== undefined)
    options.body = await readFile(path.resolve(dir, rule.bodyFile));
  return route.fulfill(options);
}

/** A `network` fixture: its rules, or the HAR file it replays, mock the page's requests from before the first navigation until the test ends */
export function networkFixture(fixture: FixtureFile): FixtureDef {
  // Checked now for every environment, so a broken rule refuses the run instead of one test
  networkOptions(fixture, fixture.options);
  for (const environment of Object.keys(fixture.environments))
    networkOptions(fixture, optionsIn(fixture, environment));
  const dir = path.dirname(fixture.file);
  return {
    name: fixture.name,
    auto: false,
    deps: ["page"],
    scope: "test",
    option: false,
    ...(fixture.label !== undefined && { label: fixture.label }),
    ...(fixture.icon !== undefined && { icon: fixture.icon }),
    ...(fixture.description !== undefined && {
      description: fixture.description,
    }),
    setup: async (args, use) => {
      const page = args.page as Page;
      const environment = peekRunSettings()?.environment ?? "";
      const options = networkOptions(fixture, optionsIn(fixture, environment));
      if ("har" in options) {
        await replayHar(page, fixture, options);
        return use(undefined);
      }
      const { rules } = options;
      for (const rule of rules)
        await page.route(rule.url, (route) => answer(route, rule, dir));
      summarizeFixture(
        `${rules.length} ${rules.length === 1 ? "rule" : "rules"} applied`,
      );
      await use(undefined);
    },
  };
}
