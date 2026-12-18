import {
  CloudRefused,
  CloudUnreachable,
  type TokenInfo,
} from "../cloud/index.js";
import { dayMonth } from "./cloud-lines.js";

// The errors of `samurai cloud`, as the board CiTriggers words them: one line on stderr, then exit 2 (nothing ran)

/** SAMURAI_TOKEN is not set */
export const NO_TOKEN =
  "SAMURAI_TOKEN isn’t set. Make a token in your project’s Settings › API tokens in SAMURAI.";

const CHECK_TOKEN =
  "Check SAMURAI_TOKEN, or make a new one in Settings › API tokens.";

/** What the command was doing when the cloud refused: the names a sentence needs */
export interface RefusalContext {
  /** `run` for a job, `publish` for a version */
  action: "run" | "publish";
  server: string;
  /** Where the token belongs, once the cloud said */
  info?: TokenInfo;
  environment?: string;
  group?: string;
}

/** The sentence for a token that may not do this: it may only publish, or only run */
export function scopeLine(action: "run" | "publish", project: string): string {
  return action === "run"
    ? `This token can’t start runs: it may only publish. Make one with Run in ${project} › Settings › API tokens.`
    : `This token can’t publish: it may only run. Make one with Publish in ${project} › Settings › API tokens.`;
}

/** `samurai cloud run` without --env, with the environments of the project's newest version, or how to publish one when there is none */
export function needsEnvLine(info: TokenInfo): string {
  const names = info.environments ?? [];
  return names.length > 0
    ? `samurai cloud run needs --env. ${info.project.name}’s environments: ${names.join(", ")}.`
    : // Nothing published, so no environments to name (board `CiTriggersGaps`, approved by the owner on 18 Dec)
      `samurai cloud run needs --env, and --publish too: ${info.project.name} has nothing published yet, so it has no environments. For example: samurai cloud run --publish --env staging`;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;

const list = (value: unknown): string =>
  Array.isArray(value)
    ? value.filter((v) => typeof v === "string").join(", ")
    : "";

/**
 * The line for an error of a `samurai cloud` command. A refusal the board does not word says the cloud's own
 * sentence. Every refusal is exit 2: nothing ran.
 */
export function errorLine(error: unknown, context: RefusalContext): string {
  if (error instanceof CloudUnreachable)
    return `Couldn’t reach ${context.server}. Check SAMURAI_SERVER and your network.`;
  if (!(error instanceof CloudRefused))
    return error instanceof Error ? error.message : String(error);
  const { body, status } = error;
  const org = context.info?.organization.name;
  const project = context.info?.project.name;
  const env = context.environment;
  const named = (line: string | undefined) =>
    line ?? body.error ?? error.message;
  switch (body.code) {
    case "invalid_token":
      return `This token isn’t valid. ${CHECK_TOKEN}`;
    case "token_revoked":
      return text(body.revokedAt)
        ? `This token was revoked on ${dayMonth(text(body.revokedAt)!)}. ${CHECK_TOKEN}`
        : named(undefined);
    case "token_expired":
      return text(body.expiredAt)
        ? `This token expired on ${dayMonth(text(body.expiredAt)!)}. ${CHECK_TOKEN}`
        : named(undefined);
    case "token_scope":
      return named(project && scopeLine(context.action, project));
    case "token_protected":
      return named(
        context.action === "run" && env && org
          ? `This token can’t run on ${env}: it’s a protected environment. An Owner or Admin of ${org} can make a token that may.`
          : undefined,
      );
    case "token_maker_lost":
      return named(
        context.action === "run" && env && text(body.maker)
          ? `This token can’t run on ${env} any more: ${text(body.maker)}, who made it, may no longer run on protected environments.`
          : undefined,
      );
    case "plan_required":
      return named(
        org &&
          `${org}’s plan has no cloud runs. They’re part of Team; an Owner of ${org} can change the plan.`,
      );
    case "hosted_not_available":
      return "SAMURAI’s hosted runners aren’t taking new runs right now. Use --runs-on company, or try again later.";
    case "hosted_hours_used":
      return named(
        org && text(body.until)
          ? `${org}’s hosted hours are used until ${dayMonth(text(body.until)!)}. Use --runs-on company.`
          : undefined,
      );
    case "queue_full":
      return named(
        project &&
          `${project} has 100 runs waiting, the most a project may have. Try again when some have run.`,
      );
    case "hosted_daily_limit":
      return named(
        org &&
          `${org} started 200 hosted runs today, the most in a day. Use --runs-on company, or try again tomorrow.`,
      );
    case "unknown_environment":
      return named(
        project &&
          env &&
          `${project} has no environment “${env}”. Its environments: ${list(body.environments)}.`,
      );
    case "unknown_group":
      return named(
        project &&
          context.group &&
          `${project} has no group “${context.group}”. Its groups: ${list(body.groups)}.`,
      );
    case "framework_too_old":
      return named(
        project && text(body.frameworkVersion) && text(body.minimum)
          ? `${project} uses @revektory/samurai-framework ${text(body.frameworkVersion)}; cloud runs need ${text(body.minimum)} or later. Update it: npm install @revektory/samurai-framework@latest`
          : undefined,
      );
    case "hosted_protected":
      return named(
        env &&
          `SAMURAI’s hosted runners don’t run protected environments like ${env}. Use --runs-on company.`,
      );
    case "storage_unavailable":
      return "SAMURAI can’t store runs right now, so nothing was started. Try again in a few minutes.";
    case "bucket_unreachable":
      return named(
        text(body.company) &&
          `${text(body.company)}’s own storage bucket can’t be reached, so nothing was started. An Owner can check it under Company › Storage.`,
      );
    case "no_snapshot":
      return named(
        project &&
          `${project} has nothing published yet. Add --publish, or run samurai cloud publish first.`,
      );
    default:
      // An unknown token without a code is still an unknown token
      return status === 401 && !body.code
        ? `This token isn’t valid. ${CHECK_TOKEN}`
        : named(undefined);
  }
}
