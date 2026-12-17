import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ciContext } from "./cloud-context.js";

const SHA = "9f3e2a1c4b5d6e7f8091a2b3c4d5e6f708192a3b";

describe("the CI context a publish and a run send", () => {
  it("is read from GitLab CI", () => {
    assert.deepEqual(
      ciContext({
        CI_COMMIT_SHA: SHA,
        CI_COMMIT_REF_NAME: "main",
        CI_JOB_URL: "https://gitlab.example.com/shop/-/jobs/48211",
      }),
      {
        commit: SHA,
        ref: "main",
        url: "https://gitlab.example.com/shop/-/jobs/48211",
      },
    );
  });

  it("is read from GitHub Actions, with the run's address", () => {
    assert.deepEqual(
      ciContext({
        GITHUB_SHA: SHA,
        GITHUB_REF_NAME: "release/1.2",
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_REPOSITORY: "harbor/shop-e2e",
        GITHUB_RUN_ID: "123456",
      }),
      {
        commit: SHA,
        ref: "release/1.2",
        url: "https://github.com/harbor/shop-e2e/actions/runs/123456",
      },
    );
  });

  it("the flags win, and nothing is sent outside CI", () => {
    assert.deepEqual(
      ciContext(
        { CI_COMMIT_SHA: SHA, CI_COMMIT_REF_NAME: "main" },
        { commit: "abcdef1", url: "https://ci.example.com/1" },
      ),
      { commit: "abcdef1", ref: "main", url: "https://ci.example.com/1" },
    );
    assert.equal(ciContext({}), undefined);
  });

  it("leaves out what the cloud would refuse from the CI, and refuses it when typed", () => {
    assert.deepEqual(
      ciContext({ CI_COMMIT_SHA: "not-a-sha", CI_COMMIT_REF_NAME: "main" }),
      { ref: "main" },
    );
    assert.throws(() => ciContext({}, { commit: "xyz" }), /--commit/);
    assert.throws(() => ciContext({}, { url: "ftp://x" }), /--ci-url/);
  });
});
