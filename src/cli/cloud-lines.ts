import {
  MAX_ARCHIVE_BYTES,
  type JobEvent,
  type JobView,
} from "../cloud/index.js";

// The words of `samurai cloud run` and `samurai cloud publish`, one line per event (board CiTriggers)

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "12 Dec", in this computer's time zone */
export function dayMonth(iso: string): string {
  const at = new Date(iso);
  return `${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

/** "14:04", in this computer's time zone */
function clock(iso: string): string {
  const at = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th");
  return `${n}${suffix}`;
}

/** "3m 12s", "45s", "1h 2m" */
export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** "Published · version 17 Dec, 14:01 · 142 tests · commit 9f3e2a1" */
export function publishedLine(input: {
  completedAt: string | null;
  testCount: number;
  commit?: string | undefined;
}): string {
  const at = input.completedAt ?? new Date().toISOString();
  return [
    `Published · version ${dayMonth(at)}, ${clock(at)}`,
    `${input.testCount} tests`,
    ...(input.commit ? [`commit ${input.commit.slice(0, 7)}`] : []),
  ].join(" · ");
}

/** "Published · nothing changed since 17 Dec, 14:01": the same version was complete already */
export function unchangedLine(completedAt: string): string {
  return `Published · nothing changed since ${dayMonth(completedAt)}, ${clock(completedAt)}`;
}

const MB = 1024 * 1024;

/** "Too large to publish: 63 MB, the limit is 50 MB. The largest folder is fixtures/videos (41 MB). …" */
export function tooLargeLine(
  archiveBytes: number,
  largest: { name: string; bytes: number },
): string {
  return `Too large to publish: ${Math.round(archiveBytes / MB)} MB, the limit is ${MAX_ARCHIVE_BYTES / MB} MB. The largest folder is ${largest.name} (${Math.round(largest.bytes / MB)} MB). Leave large files out in .samuraiignore.`;
}

/** Why the cloud picked where it did (board RunsOnAuto), or nothing: "no company runner online", "hosted runners don’t run production" */
function pickedReason(picked: JobView["picked"]): string | undefined {
  switch (picked?.reason) {
    case "no_runner_online":
      return "no company runner online";
    case "protected":
      return picked.environment
        ? `hosted runners don’t run ${picked.environment}`
        : undefined;
    case "chrome_only":
      return "hosted runners run Chrome only";
    case "hours_used":
      return picked.until
        ? `the hosted hours are used until ${dayMonth(picked.until)}`
        : "the hosted hours are used";
    case "hosted_closed":
      return "hosted runners aren’t taking new runs";
    case "no_hosted_plan":
      return "the plan has no hosted runners";
    default:
      return undefined;
  }
}

/** "Queued on the company’s runners · 1st in line · <link>", with the reason after the place when the cloud picked it */
export function queuedLine(job: JobView, link: string): string {
  const position = job.hosted ? job.hostedWait?.position : job.position;
  const reason = pickedReason(job.picked);
  return [
    `Queued on ${job.hosted ? "hosted runners" : "the company’s runners"}`,
    ...(reason ? [reason] : []),
    ...(position ? [`${ordinal(position)} in line`] : []),
    link,
  ].join(" · ");
}

/** What a queued job waits for, when the board words it: a hosted slot, or a runner that is offline */
export function waitingLine(job: JobView): string | undefined {
  if (job.state !== "queued") return undefined;
  const wait = job.hostedWait;
  if (job.hosted && wait && !wait.hoursUsed && wait.inUse >= wait.slots)
    return `Queued · waiting for a hosted slot: ${wait.inUse} of ${wait.slots} in use`;
  const runners = job.waitingFor?.runners ?? [];
  if (job.hosted || runners.some((r) => r.state === "online")) return undefined;
  const offline = runners
    .filter((r) => r.state === "offline" && r.lastSeenAt)
    .sort((a, b) => b.lastSeenAt!.localeCompare(a.lastSeenAt!))[0];
  return offline
    ? `Waiting for a runner · ${offline.name} is offline since ${clock(offline.lastSeenAt!)}`
    : undefined;
}

/** How many tests a job finished and how many it holds, from its result or else its runner's last count */
function counts(job: JobView) {
  const passed = job.result?.passed ?? job.progress?.passed ?? 0;
  const failed = job.result?.failed ?? job.progress?.failed ?? 0;
  return { passed, failed, total: job.progress?.total };
}

/** "Running on runner-eu · 12/40 tests"; none before the runner has counted the tests */
export function runningLine(
  job: JobView,
): { line: string; done: number } | undefined {
  const progress = job.progress;
  if (job.state !== "running" || !progress || progress.total <= 0)
    return undefined;
  const done = progress.passed + progress.failed;
  const where = job.runner?.name ?? (job.hosted ? "hosted runners" : undefined);
  return {
    line: `Running${where ? ` on ${where}` : ""} · ${done}/${progress.total} tests`,
    done,
  };
}

/** The states a job does not leave */
export const ENDED = new Set([
  "succeeded",
  "failed",
  "cancelled",
  "timed_out",
  "lost",
  "missed",
]);

/** The last line of a job that ended, the stream it goes to and the exit code */
export interface Ending {
  line: string;
  stream: "out" | "err";
  code: 0 | 1 | 2 | 3;
}

const of = (done: number, total: number | undefined) =>
  total === undefined ? "" : `${done} of ${total}`;

/** The line a job that ended says, and the exit code: 0 passed, 1 a test failed, 3 the run didn't finish */
export function endingOf(
  job: JobView,
  events: JobEvent[],
  link: string,
): Ending {
  const { passed, failed, total } = counts(job);
  const done = passed + failed;
  switch (job.state) {
    case "succeeded": {
      const ms =
        job.durationMs ??
        (job.startedAt && job.finishedAt
          ? Date.parse(job.finishedAt) - Date.parse(job.startedAt)
          : 0);
      return failed > 0 || job.result?.status === "failed"
        ? {
            line: `Failed · ${failed} failed, ${passed} passed in ${duration(ms)} · ${link}`,
            stream: "out",
            code: 1,
          }
        : {
            line: `Passed · ${passed} passed in ${duration(ms)} · ${link}`,
            stream: "out",
            code: 0,
          };
    }
    case "missed":
      return ended(
        `No runner came online in 6 hours, so the run was marked missed. ${link}`,
      );
    case "lost":
      return ended(`No runner finished this run. ${link}`);
    case "cancelled": {
      const at = job.cancelRequestedAt ?? job.finishedAt;
      const by = job.cancelRequestedByName
        ? ` by ${job.cancelRequestedByName}`
        : "";
      const after =
        total === undefined ? "" : `, after ${of(done, total)} tests`;
      return ended(
        `Cancelled${by}${at ? ` at ${clock(at)}` : ""}${after}. ${link}`,
      );
    }
    case "timed_out": {
      const minutes = Math.round(job.timeoutSeconds / 60);
      const finished =
        total === undefined ? "" : ` ${of(done, total)} tests finished.`;
      return ended(
        `Stopped after ${minutes} minutes, its limit.${finished} ${link}`,
      );
    }
    default: {
      // `failed`: the runner could not run it. The board has no words for it: the runner's own message, else its kind
      const failedEvent = [...events]
        .reverse()
        .find((e) => e.kind === "failed");
      const message = failedEvent?.detail?.message;
      return ended(
        `${typeof message === "string" && message ? message : (job.failureKind ?? job.state)} ${link}`,
      );
    }
  }
}

const ended = (line: string): Ending => ({ line, stream: "err", code: 3 });
