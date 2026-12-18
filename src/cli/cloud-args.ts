import type { JobRequest } from "../cloud/index.js";
import { FLAGS, type CommandValues } from "./flags.js";

// The command line of `samurai cloud`, read with the words of the board CiTriggersGaps: a mistake throws, which is exit 2

/** What `samurai cloud run` was asked, read from the command line; the environment is checked once the project's are known */
export interface RunAsked {
  environment?: string;
  group?: string;
  browsers?: string[];
  /** Unset without --runs-on: the cloud picks (the company's runners when one is online, else hosted when it can run there) */
  target?: JobRequest["target"];
  publish: boolean;
  wait: boolean;
}

/** Hosted runners run Chrome only (board RunsOnAuto): `--runs-on hosted --browser firefox` is a mistake, exit 2 */
export const HOSTED_CHROME_ONLY =
  "SAMURAI’s hosted runners run Chrome only. Use --runs-on company for Firefox.";

/** "--runs-on takes hosted or company, not “cloud”." */
const takes = (flag: string, allowed: [string, string], value: string) =>
  new Error(`--${flag} takes ${allowed[0]} or ${allowed[1]}, not “${value}”.`);

/** The flags of `samurai cloud run` */
export function readRun(values: CommandValues): RunAsked {
  const groups = values.group ?? [];
  if (groups.length > 1) throw new Error("samurai cloud run takes one --group");
  const browsers = values.browser ?? [];
  for (const b of browsers)
    if (b !== "chrome" && b !== "firefox")
      throw takes("browser", ["chrome", "firefox"], b);
  const runsOn = values["runs-on"];
  if (runsOn !== undefined && runsOn !== "company" && runsOn !== "hosted")
    throw takes("runs-on", ["hosted", "company"], runsOn);
  if (runsOn === "hosted" && browsers.includes("firefox"))
    throw new Error(HOSTED_CHROME_ONLY);
  return {
    ...(values.env !== undefined && { environment: values.env }),
    ...(groups[0] !== undefined && { group: groups[0] }),
    ...(browsers.length > 0 && { browsers: [...new Set(browsers)] }),
    ...(runsOn !== undefined && {
      target: runsOn === "hosted" ? "hosted" : "any-company-runner",
    }),
    publish: values.publish === true,
    wait: values.wait === true,
  };
}

const spellings = (usage: string) =>
  usage.split(/[ ,]+/).filter((part) => /^--?[a-z]/i.test(part));

/** Every spelling the command line knows, and those that take a value */
const KNOWN = new Set([
  ...Object.values(FLAGS).flatMap((f) => spellings(f.usage)),
  "--no-headless",
  "-h",
  "--help",
  "-v",
  "--version",
]);
const TAKE_VALUE = new Set(
  Object.values(FLAGS)
    .filter((f) => f.kind !== "switch")
    .flatMap((f) => spellings(f.usage)),
);

/** How many letters to change to turn one word into the other */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length]!;
}

/**
 * Refuses an option no command knows: "Unknown option --enviroment. Did you mean --env? See samurai cloud run --help."
 * @param args the command line after `cloud`
 * @param flags the options of `samurai cloud`, as typed (`--env`), the nearest of which is suggested
 */
export function refuseUnknownOption(
  args: readonly string[],
  flags: readonly string[],
): void {
  for (let i = 0; i < args.length && args[i] !== "--"; i++) {
    const arg = args[i]!;
    if (!arg.startsWith("--")) continue;
    const [flag, value] = arg.split("=", 2) as [string, string | undefined];
    if (KNOWN.has(flag)) {
      if (value === undefined && TAKE_VALUE.has(flag)) i++;
      continue;
    }
    const nearest = [...flags].sort(
      (a, b) => distance(flag, a) - distance(flag, b),
    )[0];
    const sub = args[0] === "publish" || args[0] === "run" ? ` ${args[0]}` : "";
    throw new Error(
      `Unknown option ${flag}.${nearest ? ` Did you mean ${nearest}?` : ""} See samurai cloud${sub} --help.`,
    );
  }
}
