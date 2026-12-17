import type { CiContext } from "../cloud/index.js";

const COMMIT = /^[0-9a-f]{7,64}$/i;

const isHttp = (value: string) => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** The first value that is set and not empty */
const first = (...values: (string | undefined)[]) =>
  values.find((v) => v !== undefined && v.trim() !== "")?.trim();

/** The run's page on GitHub Actions, from the variables every workflow has */
function githubRunUrl(env: Partial<NodeJS.ProcessEnv>): string | undefined {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = env;
  return GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
    ? `${GITHUB_SERVER_URL.replace(/\/+$/, "")}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
    : undefined;
}

/**
 * Where this publish or run comes from in CI: the commit, its branch or tag and the CI job's page, read from GitLab
 * CI (`CI_COMMIT_SHA`, `CI_COMMIT_REF_NAME`, `CI_JOB_URL`) and GitHub Actions (`GITHUB_SHA`, `GITHUB_REF_NAME`, the
 * run's address). `--commit`, `--ref` and `--ci-url` win. A value the cloud would refuse is left out when it comes
 * from the CI, and is a mistake when it was typed. None when nothing is known.
 */
export function ciContext(
  env: Partial<NodeJS.ProcessEnv>,
  typed: { commit?: string; ref?: string; url?: string } = {},
): CiContext | undefined {
  if (typed.commit !== undefined && !COMMIT.test(typed.commit))
    throw new Error("--commit takes a commit hash: 7 to 64 hex digits");
  if (typed.url !== undefined && !isHttp(typed.url))
    throw new Error("--ci-url takes an http or https address");
  if (typed.ref !== undefined && typed.ref.length > 200)
    throw new Error("--ref takes at most 200 characters");
  const commit = first(typed.commit, env.CI_COMMIT_SHA, env.GITHUB_SHA);
  const ref = first(typed.ref, env.CI_COMMIT_REF_NAME, env.GITHUB_REF_NAME);
  const url = first(typed.url, env.CI_JOB_URL, githubRunUrl(env));
  const context: CiContext = {
    ...(commit && COMMIT.test(commit) && { commit: commit.toLowerCase() }),
    ...(ref && ref.length <= 200 && { ref }),
    ...(url && url.length <= 500 && isHttp(url) && { url }),
  };
  return Object.keys(context).length > 0 ? context : undefined;
}
