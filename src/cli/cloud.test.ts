import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { io } from "../testing/cli-io.js";
import { job } from "../testing/cloud-job.js";
import { main } from "./main.js";

const TOKEN_INFO = {
  organization: { id: "o1", name: "Harbor Digital", slug: "harbor-digital" },
  project: { id: "p1", name: "Harbor Shop" },
  token: {
    name: "deploy-ci",
    scopes: ["run"],
    protected: false,
    protectedLost: false,
    expiresAt: null,
  },
  projectUrl: "https://app.samuraitesting.com/harbor-digital/projects/p1",
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Answers the cloud's calls by path, and remembers them */
function fakeCloud(answer: (method: string, path: string) => Response) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method ?? "GET",
      url,
      ...(init.body !== undefined && { body: JSON.parse(init.body as string) }),
    });
    return answer(init.method ?? "GET", new URL(url).pathname);
  }) as typeof fetch;
  return calls;
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

async function cloud(argv: string[], env: Record<string, string>) {
  const cli = io();
  cli.target.env = env;
  const code = await main(["cloud", ...argv], cli.target);
  return { code, out: cli.out(), err: cli.err() };
}

describe("samurai cloud run", () => {
  it("starts a run on the company's runners with the CI's commit, says where it waits and exits 0", async () => {
    const calls = fakeCloud((method, path) =>
      path === "/api/ci/token"
        ? json(200, TOKEN_INFO)
        : json(201, { job: job({ position: 2 }) }),
    );
    const result = await cloud(
      ["run", "--env", "staging", "--group", "Checkout"],
      {
        SAMURAI_TOKEN: "smpt_x",
        CI_COMMIT_SHA: "9f3e2a1c",
        CI_COMMIT_REF_NAME: "main",
      },
    );
    assert.equal(result.err, "");
    assert.equal(
      result.out,
      "Queued on the company’s runners · 2nd in line · https://app.samuraitesting.com/harbor-digital/projects/p1/runs/4833\n",
    );
    assert.equal(result.code, 0);
    assert.equal(calls[0]!.url, "https://app.samuraitesting.com/api/ci/token");
    // no --runs-on: no target, so the cloud picks the company's runners or hosted
    assert.deepEqual(calls[1]!.body, {
      environment: "staging",
      group: "Checkout",
      ci: { commit: "9f3e2a1c", ref: "main" },
    });
  });

  it("asks for hosted runners and the browsers named, on SAMURAI_SERVER", async () => {
    const calls = fakeCloud((method, path) =>
      path === "/api/ci/token"
        ? json(200, TOKEN_INFO)
        : json(409, { error: "x", code: "hosted_not_available" }),
    );
    const result = await cloud(
      ["run", "-e", "staging", "--runs-on", "hosted", "-b", "chrome"],
      {
        SAMURAI_TOKEN: "smpt_x",
        SAMURAI_SERVER: "https://samurai.example.com/",
      },
    );
    assert.equal(
      calls[1]!.url,
      "https://samurai.example.com/api/orgs/o1/projects/p1/jobs",
    );
    assert.deepEqual(calls[1]!.body, {
      environment: "staging",
      target: "hosted",
      browsers: ["chrome"],
    });
    assert.equal(
      result.err,
      "SAMURAI’s hosted runners aren’t taking new runs right now. Use --runs-on company, or try again later.\n",
    );
    assert.equal(result.code, 2);
  });

  it("refuses Firefox on hosted runners before anything is sent", async () => {
    const calls = fakeCloud(() => json(200, TOKEN_INFO));
    const result = await cloud(
      ["run", "-e", "staging", "--runs-on", "hosted", "-b", "firefox"],
      { SAMURAI_TOKEN: "smpt_x" },
    );
    assert.equal(
      result.err,
      "SAMURAI’s hosted runners run Chrome only. Use --runs-on company for Firefox.\n",
    );
    assert.equal(result.code, 2);
    assert.equal(calls.length, 0);
  });

  it("refuses a token that may not do it before anything is sent", async () => {
    const calls = fakeCloud(() => json(200, TOKEN_INFO));
    const result = await cloud(["publish"], { SAMURAI_TOKEN: "smpt_x" });
    assert.equal(
      result.err,
      "This token can’t publish: it may only run. Make one with Publish in Harbor Shop › Settings › API tokens.\n",
    );
    assert.equal(result.code, 2);
    assert.equal(calls.length, 1);
  });

  it("needs SAMURAI_TOKEN", async () => {
    const calls = fakeCloud(() => json(500, {}));
    const result = await cloud(["run", "--env", "staging"], {});
    assert.equal(
      result.err,
      "SAMURAI_TOKEN isn’t set. Make a token in your project’s Settings › API tokens in SAMURAI.\n",
    );
    assert.equal(result.code, 2);
    assert.equal(calls.length, 0);
  });

  it("needs --env, and names the project's environments", async () => {
    const calls = fakeCloud(() =>
      json(200, {
        ...TOKEN_INFO,
        environments: ["production", "staging", "dev"],
      }),
    );
    const result = await cloud(["run", "--wait"], { SAMURAI_TOKEN: "smpt_x" });
    assert.equal(
      result.err,
      "samurai cloud run needs --env. Harbor Shop’s environments: production, staging, dev.\n",
    );
    assert.equal(result.code, 2);
    assert.equal(calls.length, 1);
  });

  it("refuses an unknown option and a value a flag doesn't take, before anything is sent", async () => {
    const calls = fakeCloud(() => json(200, TOKEN_INFO));
    const unknown = await cloud(["run", "--enviroment", "staging"], {
      SAMURAI_TOKEN: "smpt_x",
    });
    assert.equal(
      unknown.err,
      "Unknown option --enviroment. Did you mean --env? See samurai cloud run --help.\n",
    );
    assert.equal(unknown.code, 2);
    const bad = await cloud(["run", "-e", "staging", "--runs-on", "cloud"], {
      SAMURAI_TOKEN: "smpt_x",
    });
    assert.equal(bad.err, "--runs-on takes hosted or company, not “cloud”.\n");
    assert.equal(bad.code, 2);
    assert.equal(calls.length, 0);
  });

  it("says a hosted run can't go to a protected environment, naming it", async () => {
    fakeCloud((method, path) =>
      path === "/api/ci/token"
        ? json(200, TOKEN_INFO)
        : json(409, { error: "x", code: "hosted_protected" }),
    );
    const result = await cloud(
      ["run", "-e", "production", "--runs-on", "hosted"],
      { SAMURAI_TOKEN: "smpt_x" },
    );
    assert.equal(
      result.err,
      "SAMURAI’s hosted runners don’t run protected environments like production. Use --runs-on company.\n",
    );
    assert.equal(result.code, 2);
  });
});
