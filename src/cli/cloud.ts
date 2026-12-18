import path from "node:path";
import {
  biggestParts,
  MAX_ARCHIVE_BYTES,
  packProject,
  publishPacked,
  readJob,
  readToken,
  startJob,
  type CiContext,
  type CloudClient,
  type TokenInfo,
} from "../cloud/index.js";
import {
  errorLine,
  needsEnvLine,
  NO_TOKEN,
  scopeLine,
  type RefusalContext,
} from "./cloud-errors.js";
import { readRun, type RunAsked } from "./cloud-args.js";
import { ciContext } from "./cloud-context.js";
import { projectFacts } from "./cloud-facts.js";
import { followJob } from "./cloud-follow.js";
import {
  publishedLine,
  queuedLine,
  tooLargeLine,
  unchangedLine,
} from "./cloud-lines.js";
import type { Invocation } from "./commands.js";
import type { Io } from "./io.js";

/** The cloud a command talks to when SAMURAI_SERVER is not set */
const DEFAULT_SERVER = "https://app.samuraitesting.com";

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
    if (run && run.environment === undefined) {
      io.err(`${needsEnvLine(info)}\n`);
      return 2;
    }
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
    return await runJob(
      client,
      info,
      { ...run, environment: run.environment! },
      snapshot,
      ci,
      io,
    );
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
  if (packed.archive.length > MAX_ARCHIVE_BYTES) {
    const [largest] = biggestParts(packed.declaration.files, 1);
    throw new Error(
      tooLargeLine(packed.archive.length, largest ?? { name: "", bytes: 0 }),
    );
  }
  const { completedAt, changed } = await publishPacked(client, info, packed);
  io.out(
    `${
      !changed && completedAt
        ? unchangedLine(completedAt)
        : publishedLine({
            completedAt,
            testCount: packed.declaration.testCount,
            commit: ci?.commit,
          })
    }\n`,
  );
  return packed.sha;
}

/** Starts the job, says where it waits, and follows it with --wait */
async function runJob(
  client: CloudClient,
  info: TokenInfo,
  run: RunAsked & { environment: string },
  snapshot: string | undefined,
  ci: CiContext | undefined,
  io: Io,
): Promise<number> {
  const job = await startJob(client, info, {
    environment: run.environment,
    ...(run.target && { target: run.target }),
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
