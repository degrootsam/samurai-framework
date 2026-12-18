import {
  cloudRequest,
  CloudRefused,
  CloudUnreachable,
  type CloudClient,
} from "./client.js";
import type { CiContext } from "./declaration.js";
import type { PackedProject } from "./project.js";

/** Where a token belongs, as `GET /api/ci/token` answers */
export interface TokenInfo {
  organization: { id: string; name: string; slug: string };
  project: { id: string; name: string };
  token: {
    name: string;
    scopes: ("publish" | "run")[];
    protected: boolean;
    protectedLost: boolean;
    expiresAt: string | null;
  };
  /** The project's page in the web app; a run's page is `<projectUrl>/runs/<runId>` */
  projectUrl: string;
  /** The environments of the project's newest version, by name; none before anything is published */
  environments?: string[];
}

/** How far a running job is, as its runner last said */
export interface JobProgress {
  started: number;
  passed: number;
  failed: number;
  total: number;
}

/** A runner that could take a queued job, and how it stands */
export interface WaitingRunner {
  name: string;
  state: "online" | "offline" | "never";
  lastSeenAt: string | null;
}

/** The parts of a job's view the command reads */
export interface JobView {
  id: string;
  state:
    | "queued"
    | "claimed"
    | "running"
    | "succeeded"
    | "failed"
    | "cancelled"
    | "timed_out"
    | "lost"
    | "missed";
  hosted: boolean;
  /** Why the cloud put a job without a target where it did, when that is worth saying; only in the answer to its start */
  picked?: {
    reason:
      | "no_runner_online"
      | "protected"
      | "chrome_only"
      | "hours_used"
      | "hosted_closed"
      | "no_hosted_plan";
    environment?: string;
    until?: string;
  } | null;
  runId: string;
  runner: { id: string; name: string | null } | null;
  /** The place in the line for a company runner (1 is next) */
  position: number | null;
  waitingFor: { runners: WaitingRunner[]; missedAt: string } | null;
  /** What a queued hosted job waits for */
  hostedWait: {
    slots: number;
    inUse: number;
    position: number;
    hoursUsed: boolean;
    resetsAt: string | null;
  } | null;
  cancelRequestedByName: string | null;
  cancelRequestedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  timeoutSeconds: number;
  progress: JobProgress | null;
  failureKind: string | null;
  durationMs: number | null;
  /** The uploaded run's result, once it is complete */
  result?: {
    status: string;
    passed: number;
    failed: number;
    skipped: number;
  } | null;
}

/** One event of a job's timeline */
export interface JobEvent {
  kind: string;
  detail?: Record<string, unknown> | null;
}

/** What starts a job: the environment, and what to run where */
export interface JobRequest {
  environment: string;
  snapshot?: string;
  group?: string;
  browsers?: string[];
  /** Left out, the cloud picks: the company's runners when one is online, else hosted where it may run (an older cloud: the company's runners) */
  target?: "any-company-runner" | "hosted";
  ci?: CiContext;
}

const projectPath = (info: TokenInfo) =>
  `/api/orgs/${encodeURIComponent(info.organization.id)}/projects/${encodeURIComponent(info.project.id)}`;

/**
 * Where the token belongs: its organisation, project and rights.
 * @param client the cloud and the token
 */
export const readToken = (client: CloudClient): Promise<TokenInfo> =>
  cloudRequest<TokenInfo>(client, "GET", "/api/ci/token");

/**
 * Publishes a packed project: declares it, sends the archive to the address the cloud gives (none when the same
 * content is there already) and completes it. Resolves with when the version was completed, and `changed: false`
 * when the same version was complete already (nothing was sent).
 * @param client the cloud and the token
 * @param info where the token belongs
 * @param packed the archive and its declaration
 */
export async function publishPacked(
  client: CloudClient,
  info: TokenInfo,
  packed: PackedProject,
): Promise<{ completedAt: string | null; changed: boolean }> {
  const path = `${projectPath(info)}/snapshots/${packed.sha}`;
  const declared = await cloudRequest<{
    snapshot?: { completedAt: string | null };
    upload: { url: string; headers?: Record<string, string> } | null;
  }>(client, "PUT", path, packed.declaration);
  if (!declared.upload && declared.snapshot?.completedAt)
    return { completedAt: declared.snapshot.completedAt, changed: false };
  if (declared.upload) await upload(client, declared.upload, packed.archive);
  const done = await cloudRequest<{
    snapshot: { completedAt: string | null };
  }>(client, "POST", `${path}/complete`, {});
  return { completedAt: done.snapshot.completedAt, changed: true };
}

async function upload(
  client: CloudClient,
  to: { url: string; headers?: Record<string, string> },
  archive: Buffer,
): Promise<void> {
  const call = client.fetch ?? fetch;
  let res: Response;
  try {
    res = await call(to.url, {
      method: "PUT",
      headers: to.headers ?? {},
      body: archive as unknown as BodyInit,
    });
  } catch {
    throw new CloudUnreachable(client.server);
  }
  if (!res.ok)
    throw new CloudRefused(res.status, {
      error: "The files could not be sent. Nothing changed in the cloud.",
    });
}

/**
 * Starts a job of the token's project.
 * @param client the cloud and the token
 * @param info where the token belongs
 * @param request what to run where
 */
export async function startJob(
  client: CloudClient,
  info: TokenInfo,
  request: JobRequest,
): Promise<JobView> {
  const { job } = await cloudRequest<{ job: JobView }>(
    client,
    "POST",
    `${projectPath(info)}/jobs`,
    request,
  );
  return job;
}

/**
 * A job as it stands now, with its timeline.
 * @param client the cloud and the token
 * @param info where the token belongs
 * @param id the job's id
 */
export const readJob = (
  client: CloudClient,
  info: TokenInfo,
  id: string,
): Promise<{ job: JobView; events: JobEvent[] }> =>
  cloudRequest(
    client,
    "GET",
    `${projectPath(info)}/jobs/${encodeURIComponent(id)}`,
  );
