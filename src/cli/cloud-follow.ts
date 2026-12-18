import {
  CloudUnreachable,
  type JobEvent,
  type JobView,
} from "../cloud/index.js";
import {
  ENDED,
  endingOf,
  runningLine,
  waitingLine,
  type Ending,
} from "./cloud-lines.js";

/** How often the job is asked how it stands */
export const POLL_MS = 5_000;
/** A new Running line at most this often */
const RUNNING_EVERY_MS = 20_000;
/** Dropped connections in a row that are tried again before the command gives up */
const RETRIES = 3;

/** What following a job needs; replaced in tests */
export interface FollowDeps {
  read(id: string): Promise<{ job: JobView; events: JobEvent[] }>;
  sleep(ms: number): Promise<void>;
  now(): number;
  out(line: string): void;
}

/**
 * Follows a job until it ends: a line when what it waits for changes, a Running line when its count changes (at
 * most every 20 seconds), and the ending. A dropped connection is tried again a few times; after that the
 * `CloudUnreachable` is thrown, as is any refusal.
 * @param job the job as it was started
 * @param link the run's page
 * @param deps the cloud call, the clock and the output
 */
export async function followJob(
  job: JobView,
  link: string,
  deps: FollowDeps,
): Promise<Ending> {
  let waiting: string | undefined;
  let shownDone: number | undefined;
  let shownAt = -Infinity;
  let current = job;
  let events: JobEvent[] = [];
  let failures = 0;
  for (;;) {
    if (ENDED.has(current.state)) return endingOf(current, events, link);
    const waits = waitingLine(current);
    if (waits && waits !== waiting) deps.out(waits);
    waiting = waits;
    const running = runningLine(current);
    if (
      running &&
      running.done !== shownDone &&
      deps.now() - shownAt >= RUNNING_EVERY_MS
    ) {
      deps.out(running.line);
      shownDone = running.done;
      shownAt = deps.now();
    }
    await deps.sleep(POLL_MS);
    try {
      ({ job: current, events } = await deps.read(current.id));
      failures = 0;
    } catch (error) {
      if (!(error instanceof CloudUnreachable) || ++failures > RETRIES)
        throw error;
    }
  }
}
