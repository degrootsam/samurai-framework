import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CloudRefused,
  CloudUnreachable,
  type TokenInfo,
} from "../cloud/index.js";
import {
  errorLine,
  needsEnvLine,
  type RefusalContext,
} from "./cloud-errors.js";

const info: TokenInfo = {
  organization: { id: "o1", name: "Harbor Digital", slug: "harbor-digital" },
  project: { id: "p1", name: "Harbor Shop" },
  token: {
    name: "deploy-ci",
    scopes: ["publish", "run"],
    protected: false,
    protectedLost: false,
    expiresAt: null,
  },
  projectUrl: "https://app.samuraitesting.com/harbor-digital/projects/p1",
};
const run: RefusalContext = {
  action: "run",
  server: "https://app.samuraitesting.com",
  info,
  environment: "production",
  group: "Checkout",
};
const refused = (status: number, body: Record<string, unknown>) =>
  new CloudRefused(status, { error: "The cloud's own sentence.", ...body });
const line = (
  status: number,
  body: Record<string, unknown>,
  context: RefusalContext = run,
) => errorLine(refused(status, body), context);
/** A date in this computer's zone */
const on = (month: number, day: number) =>
  new Date(2026, month, day, 12).toISOString();

describe("the errors of samurai cloud", () => {
  it("words the token's problems", () => {
    assert.equal(
      line(401, { code: "invalid_token" }),
      "This token isn’t valid. Check SAMURAI_TOKEN, or make a new one in Settings › API tokens.",
    );
    assert.equal(
      line(401, { code: "token_revoked", revokedAt: on(11, 12) }),
      "This token was revoked on 12 Dec. Check SAMURAI_TOKEN, or make a new one in Settings › API tokens.",
    );
    assert.equal(
      line(401, { code: "token_expired", expiredAt: on(11, 1) }),
      "This token expired on 1 Dec. Check SAMURAI_TOKEN, or make a new one in Settings › API tokens.",
    );
    assert.equal(
      line(403, { code: "token_scope", scopes: ["publish"] }),
      "This token can’t start runs: it may only publish. Make one with Run in Harbor Shop › Settings › API tokens.",
    );
    assert.equal(
      line(403, { code: "token_scope" }, { ...run, action: "publish" }),
      "This token can’t publish: it may only run. Make one with Publish in Harbor Shop › Settings › API tokens.",
    );
  });

  it("words protected environments, naming the environment, the organisation and the maker", () => {
    assert.equal(
      line(403, { code: "token_protected" }),
      "This token can’t run on production: it’s a protected environment. An Owner or Admin of Harbor Digital can make a token that may.",
    );
    assert.equal(
      line(403, { code: "token_maker_lost", maker: "Noor Bakker" }),
      "This token can’t run on production any more: Noor Bakker, who made it, may no longer run on protected environments.",
    );
    // A publish that changes a protected environment has no words on the board: the cloud's own
    assert.equal(
      line(403, { code: "token_protected" }, { ...run, action: "publish" }),
      "The cloud's own sentence.",
    );
  });

  it("words the plan, the hosted runners and the limits", () => {
    assert.equal(
      line(402, { code: "plan_required" }),
      "Harbor Digital’s plan has no cloud runs. They’re part of Team; an Owner of Harbor Digital can change the plan.",
    );
    assert.equal(
      line(409, { code: "hosted_not_available" }),
      "SAMURAI’s hosted runners aren’t taking new runs right now. Use --runs-on company, or try again later.",
    );
    assert.equal(
      line(429, {
        code: "hosted_hours_used",
        until: new Date(2027, 0, 1).toISOString(),
      }),
      "Harbor Digital’s hosted hours are used until 1 Jan. Use --runs-on company.",
    );
    assert.equal(
      line(429, { code: "queue_full" }),
      "Harbor Shop has 100 runs waiting, the most a project may have. Try again when some have run.",
    );
    assert.equal(
      line(429, { code: "hosted_daily_limit" }),
      "Harbor Digital started 200 hosted runs today, the most in a day. Use --runs-on company, or try again tomorrow.",
    );
  });

  it("words unknown names and a project with nothing published", () => {
    assert.equal(
      line(
        400,
        {
          code: "unknown_environment",
          environments: ["production", "staging", "dev"],
        },
        { ...run, environment: "stagin" },
      ),
      "Harbor Shop has no environment “stagin”. Its environments: production, staging, dev.",
    );
    assert.equal(
      line(400, { code: "unknown_group", groups: ["Regression", "Smoke"] }),
      "Harbor Shop has no group “Checkout”. Its groups: Regression, Smoke.",
    );
    assert.equal(
      line(409, { code: "no_snapshot" }),
      "Harbor Shop has nothing published yet. Add --publish, or run samurai cloud publish first.",
    );
  });

  it("says when the cloud can't be reached, and the cloud's own words for the rest", () => {
    assert.equal(
      errorLine(new CloudUnreachable(run.server), run),
      "Couldn’t reach https://app.samuraitesting.com. Check SAMURAI_SERVER and your network.",
    );
    // Without the versions the cloud sends, the framework line has nothing to name
    assert.equal(
      line(409, { code: "framework_too_old" }),
      "The cloud's own sentence.",
    );
    // Before the cloud said whose token it is, a plan refusal has no organisation to name
    assert.equal(
      line(402, { code: "plan_required" }, { ...run, info: undefined }),
      "The cloud's own sentence.",
    );
  });

  it("words an old framework, protected environments on hosted runners and the storage", () => {
    assert.equal(
      line(409, {
        code: "framework_too_old",
        minimum: "0.24.0",
        frameworkVersion: "0.22.1",
      }),
      "Harbor Shop uses @revektory/samurai-framework 0.22.1; cloud runs need 0.24.0 or later. Update it: npm install @revektory/samurai-framework@latest",
    );
    assert.equal(
      line(409, { code: "hosted_protected" }),
      "SAMURAI’s hosted runners don’t run protected environments like production. Use --runs-on company.",
    );
    assert.equal(
      line(503, { code: "storage_unavailable" }, { ...run, action: "publish" }),
      "SAMURAI can’t store runs right now, so nothing was started. Try again in a few minutes.",
    );
    assert.equal(
      line(503, { code: "bucket_unreachable", company: "Harbor Digital B.V." }),
      "Harbor Digital B.V.’s own storage bucket can’t be reached, so nothing was started. An Owner can check it under Company › Storage.",
    );
    // A bucket refusal that does not name the company: the cloud's own sentence
    assert.equal(
      line(503, { code: "bucket_unreachable" }),
      "The cloud's own sentence.",
    );
  });

  it("words a run without --env with the project's environments", () => {
    assert.equal(
      needsEnvLine({ ...info, environments: ["production", "staging", "dev"] }),
      "samurai cloud run needs --env. Harbor Shop’s environments: production, staging, dev.",
    );
  });

  it("words a run without --env on a project that has nothing published", () => {
    assert.equal(
      needsEnvLine({ ...info, environments: [] }),
      "samurai cloud run needs --env, and --publish too: Harbor Shop has nothing published yet, so it has no environments. For example: samurai cloud run --publish --env staging",
    );
  });
});
