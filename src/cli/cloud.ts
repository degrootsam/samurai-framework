import path from "node:path";
import {
  packProject,
  publishPacked,
  readJob,
  readToken,
  startJob,
  type CiContext,
  type CloudClient,
  type JobRequest,
  type TokenInfo,
} from "../cloud/index.js";
import {
  errorLine,
  NO_TOKEN,
  scopeLine,
  type RefusalContext,
} from "./cloud-errors.js";
import { ciContext } from "./cloud-context.js";
import { projectFacts } from "./cloud-facts.js";
import { followJob } from "./cloud-follow.js";
import { publishedLine, queuedLine } from "./cloud-lines.js";
import type { Invocation } from "./commands.js";
import type { Io } from "./io.js";

/** The cloud a command talks to when SAMURAI_SERVER is not set */
const DEFAULT_SERVER = "https://app.samuraitesting.com";

/** What `samurai cloud run` was asked, read from the command line */
interface RunAsked {
  environment: string;
  group?: string;
  browsers?: string[];
  target: JobRequest["target"];
  publish: boolean;
  wait: boolean;
}

/** The flags of `samurai cloud run`; a mistake throws, which is exit 2 */
function readRun(values: Invocation["values"]): RunAsked {
  if (!values.env) throw new Error("samurai cloud run needs --env <name>");
  const groups = values.group ?? [];
  if (groups.length > 1) throw new Error("samurai cloud run takes one --group");
  const browsers = values.browser ?? [];
  for (const b of browsers)
    if (b !== "chrome" && b !== "firefox")
      throw new Error(`--browser is chrome or firefox, not "${b}"`);
  const runsOn = values["runs-on"] ?? "company";
  if (runsOn !== "company" && runsOn !== "hosted")
    throw new Error(`--runs-on is hosted or company, not "${runsOn}"`);
  return {
    environment: values.env,
    ...(groups[0] !== undefined && { group: groups[0] }),
    ...(browsers.length > 0 && { browsers: [...new Set(browsers)] }),
    target: runsOn === "hosted" ? "hosted" : "any-company-runner",
    publish: values.publish === true,
    wait: values.wait === true,
  };
}

/** `samurai cloud publish` and `samurai cloud run`: the token's project, published and run from CI. Returns the exit code */
export async function cloudCommand(
  { values, positionals }: Invocation,
  io: Io,
): Promise<number> {
  const [sub, ...rest] = positionals;
  if ((sub !== "publish" && sub !== "run") || rest.length > 0)
    throw new Error("samurai cloud takes publish or run (samurai help cloud)");
  const run = sub === "run" ? readRun(values) : undefined;
  const ci = ciContext(io.env, {
    ...(values.commit !== undefined && { commit: values.commit }),
    ...(values.ref !== undefined && { ref: values.ref }),
    ...(values["ci-url"] !== undefined && { url: values["ci-url"] }),
  });
  const token = io.env.SAMURAI_TOKEN?.trim();
  if (!token) {
    io.err(`${NO_TOKEN}\n`);
    return 2;
  }
  const server = (io.env.SAMURAI_SERVER?.trim() || DEFAULT_SERVER).replace(
    /\/+$/,
    "",
  );
  const client: CloudClient = { server, token };
  const context: RefusalContext = {
    action: run ? "run" : "publish",
    server,
    ...(run && { environment: run.environment }),
    ...(run?.group !== undefined && { group: run.group }),
  };
  try {
    const info = await readToken(client);
    context.info = info;
    const needs = run
      ? run.publish
        ? ["publish", "run"]
        : ["run"]
      : ["publish"];
    const missing = needs.find((s) => !info.token.scopes.includes(s as "run"));
    if (missing) {
      io.err(`${scopeLine(missing as "run" | "publish", info.project.name)}\n`);
      return 2;
    }
    let snapshot: string | undefined;
    if (!run || run.publish) {
      context.action = "publish";
      snapshot = await publish(client, info, ci, io, run?.environment);
      if (!run) return 0;
      context.action = "run";
    }
    return await runJob(client, info, run, snapshot, ci, io);
  } catch (error) {
    io.err(`${errorLine(error, context)}\n`);
    return 2;
  }
}

/** Publishes the project in the working directory and says so; resolves with the version's address */
async function publish(
  client: CloudClient,
  info: TokenInfo,
  ci: CiContext | undefined,
  io: Io,
  environment: string | undefined,
): Promise<string> {
  const dir = path.resolve(".");
  const facts = await projectFacts(dir, io.env, environment);
  const packed = await packProject(dir, facts, ci);
  const { completedAt } = await publishPacked(client, info, packed);
  io.out(
    `${publishedLine({ completedAt, testCount: packed.declaration.testCount, commit: ci?.commit })}\n`,
  );
  return packed.sha;
}

/** Starts the job, says where it waits, and follows it with --wait */
async function runJob(
  client: CloudClient,
  info: TokenInfo,
  run: RunAsked,
  snapshot: string | undefined,
  ci: CiContext | undefined,
  io: Io,
): Promise<number> {
  const job = await startJob(client, info, {
    environment: run.environment,
    target: run.target,
    ...(snapshot && { snapshot }),
    ...(run.group !== undefined && { group: run.group }),
    ...(run.browsers && { browsers: run.browsers }),
    ...(ci && { ci }),
  });
  const link = `${info.projectUrl.replace(/\/+$/, "")}/runs/${job.runId}`;
  io.out(`${queuedLine(job, link)}\n`);
  if (!run.wait) return 0;
  const ending = await followJob(job, link, {
    read: (id) => readJob(client, info, id),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    out: (line) => io.out(`${line}\n`),
  });
  (ending.stream === "out" ? io.out : io.err)(`${ending.line}\n`);
  return ending.code;
}
