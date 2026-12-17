import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CloudUnreachable, type JobView } from "../cloud/index.js";
import { followJob, POLL_MS } from "./cloud-follow.js";
import { job } from "../testing/cloud-job.js";

const LINK = "https://app.samuraitesting.com/o/projects/p/runs/1";

/** A fake cloud that answers the job's states in turn, on a fake clock */
function fake(states: (Partial<JobView> | Error)[]) {
  let now = 0;
  const lines: string[] = [];
  let reads = 0;
  return {
    lines,
    reads: () => reads,
    deps: {
      read: async () => {
        const next = states[Math.min(reads++, states.length - 1)]!;
        if (next instanceof Error) throw next;
        return { job: job(next), events: [] };
      },
      sleep: async (ms: number) => void (now += ms),
      now: () => now,
      out: (line: string) => void lines.push(line),
    },
  };
}

const running = (passed: number): Partial<JobView> => ({
  state: "running",
  runner: { id: "r", name: "runner-eu" },
  progress: { started: passed, passed, failed: 0, total: 40 },
});

describe("following a run", () => {
  it("prints what it waits for once, the count at most every 20 seconds and only when it changes, then the ending", async () => {
    const offline: Partial<JobView> = {
      waitingFor: {
        missedAt: new Date(2026, 11, 17, 18).toISOString(),
        runners: [
          {
            name: "runner-ci",
            state: "offline",
            lastSeenAt: new Date(2026, 11, 17, 12, 3).toISOString(),
          },
        ],
      },
    };
    const cloud = fake([
      offline,
      offline,
      running(12), // 10 s
      running(13), // 15 s: too soon
      running(14), // 20 s
      running(14), // 25 s
      running(20), // 30 s: 20 s after 12
      running(20),
      running(20),
      {
        state: "succeeded",
        durationMs: 192_000,
        result: { status: "passed", passed: 40, failed: 0, skipped: 0 },
      },
    ]);
    const ending = await followJob(job(), LINK, cloud.deps);
    assert.deepEqual(cloud.lines, [
      "Waiting for a runner · runner-ci is offline since 12:03",
      "Running on runner-eu · 12/40 tests",
      "Running on runner-eu · 20/40 tests",
    ]);
    assert.equal(ending.line, `Passed · 40 passed in 3m 12s · ${LINK}`);
    assert.equal(ending.code, 0);
  });

  it("tries a dropped connection again a few times", async () => {
    const lost = new CloudUnreachable("https://app.samuraitesting.com");
    const cloud = fake([lost, lost, lost, { state: "lost" }]);
    const ending = await followJob(job(), LINK, cloud.deps);
    assert.equal(ending.code, 3);
    assert.equal(cloud.reads(), 4);
  });

  it("gives up when the connection stays down", async () => {
    const lost = new CloudUnreachable("https://app.samuraitesting.com");
    const cloud = fake([lost]);
    await assert.rejects(followJob(job(), LINK, cloud.deps), CloudUnreachable);
    assert.equal(cloud.reads(), 4);
  });

  it("asks every 5 seconds", () => {
    assert.equal(POLL_MS, 5000);
  });
});
