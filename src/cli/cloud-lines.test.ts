import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JobView } from "../cloud/index.js";
import { job } from "../testing/cloud-job.js";
import {
  dayMonth,
  duration,
  endingOf,
  ordinal,
  publishedLine,
  queuedLine,
  runningLine,
  tooLargeLine,
  unchangedLine,
  waitingLine,
} from "./cloud-lines.js";

const LINK =
  "https://app.samuraitesting.com/harbor-digital/projects/p1/runs/4833";
/** A time in this computer's zone, as the lines show it */
const at = (month: number, day: number, h: number, m: number) =>
  new Date(2026, month, day, h, m).toISOString();

describe("the words of samurai cloud run", () => {
  it("formats dates, places in line and durations as the board does", () => {
    assert.equal(dayMonth(at(11, 12, 16, 40)), "12 Dec");
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), [
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "101st",
    ]);
    assert.equal(duration(192_000), "3m 12s");
    assert.equal(duration(45_400), "45s");
    assert.equal(duration(3_720_000), "1h 2m");
  });

  it("says what was published, with the commit only when it was sent", () => {
    const completedAt = at(11, 17, 14, 1);
    assert.equal(
      publishedLine({ completedAt, testCount: 142, commit: "9f3e2a1c0ffee" }),
      "Published · version 17 Dec, 14:01 · 142 tests · commit 9f3e2a1",
    );
    assert.equal(
      publishedLine({ completedAt, testCount: 142 }),
      "Published · version 17 Dec, 14:01 · 142 tests",
    );
  });

  it("says when a publish changed nothing, since when", () => {
    assert.equal(
      unchangedLine(at(11, 17, 14, 1)),
      "Published · nothing changed since 17 Dec, 14:01",
    );
  });

  it("says what is too large to publish", () => {
    const MB = 1024 * 1024;
    assert.equal(
      tooLargeLine(63 * MB, { name: "fixtures/videos", bytes: 41 * MB }),
      "Too large to publish: 63 MB, the limit is 50 MB. The largest folder is fixtures/videos (41 MB). Leave large files out in .samuraiignore.",
    );
  });

  it("says where the run waits and its place in line", () => {
    assert.equal(
      queuedLine(job(), LINK),
      `Queued on the company’s runners · 1st in line · ${LINK}`,
    );
    assert.equal(
      queuedLine(
        job({
          hosted: true,
          position: null,
          hostedWait: {
            slots: 2,
            inUse: 2,
            position: 2,
            hoursUsed: false,
            resetsAt: null,
          },
        }),
        LINK,
      ),
      `Queued on hosted runners · 2nd in line · ${LINK}`,
    );
  });

  it("says why, between the place and the place in line, only when the cloud picked (board RunsOnAuto)", () => {
    const hosted = job({
      hosted: true,
      position: null,
      picked: { reason: "no_runner_online" },
      hostedWait: {
        slots: 2,
        inUse: 0,
        position: 1,
        hoursUsed: false,
        resetsAt: null,
      },
    });
    assert.equal(
      queuedLine(hosted, LINK),
      `Queued on hosted runners · no company runner online · 1st in line · ${LINK}`,
    );
    const company = (picked: JobView["picked"]) =>
      queuedLine(job({ picked }), LINK);
    assert.equal(
      company({ reason: "protected", environment: "production" }),
      `Queued on the company’s runners · hosted runners don’t run production · 1st in line · ${LINK}`,
    );
    assert.equal(
      company({ reason: "chrome_only" }),
      `Queued on the company’s runners · hosted runners run Chrome only · 1st in line · ${LINK}`,
    );
    assert.equal(
      company({ reason: "hours_used", until: at(0, 1, 12, 0) }),
      `Queued on the company’s runners · the hosted hours are used until 1 Jan · 1st in line · ${LINK}`,
    );
    assert.equal(
      company({ reason: "hosted_closed" }),
      `Queued on the company’s runners · hosted runners aren’t taking new runs · 1st in line · ${LINK}`,
    );
    assert.equal(
      company({ reason: "no_hosted_plan" }),
      `Queued on the company’s runners · the plan has no hosted runners · 1st in line · ${LINK}`,
    );
    // a runner online, or --runs-on given: nothing added
    assert.equal(
      company(null),
      `Queued on the company’s runners · 1st in line · ${LINK}`,
    );
  });

  it("names a full hosted pool and an offline runner, and nothing else", () => {
    const hosted = job({
      hosted: true,
      hostedWait: {
        slots: 2,
        inUse: 2,
        position: 1,
        hoursUsed: false,
        resetsAt: null,
      },
    });
    assert.equal(
      waitingLine(hosted),
      "Queued · waiting for a hosted slot: 2 of 2 in use",
    );
    assert.equal(
      waitingLine({
        ...hosted,
        hostedWait: { ...hosted.hostedWait!, inUse: 1 },
      }),
      undefined,
    );
    const runners = (states: ("online" | "offline" | "never")[]) =>
      job({
        waitingFor: {
          missedAt: at(11, 17, 18, 0),
          runners: states.map((state, i) => ({
            name: `runner-${i}`,
            state,
            lastSeenAt: state === "never" ? null : at(11, 17, 12, i),
          })),
        },
      });
    assert.equal(
      waitingLine(runners(["offline", "offline"])),
      "Waiting for a runner · runner-1 is offline since 12:01",
    );
    assert.equal(waitingLine(runners(["offline", "online"])), undefined);
    assert.equal(waitingLine(runners(["never"])), undefined);
  });

  it("counts the finished tests of a running job on its runner", () => {
    const running = job({
      state: "running",
      runner: { id: "r", name: "runner-eu" },
      progress: { started: 14, passed: 11, failed: 1, total: 40 },
    });
    assert.deepEqual(runningLine(running), {
      line: "Running on runner-eu · 12/40 tests",
      done: 12,
    });
    assert.equal(runningLine({ ...running, progress: null }), undefined);
    assert.equal(runningLine({ ...running, state: "claimed" }), undefined);
  });
});

describe("how a run ends", () => {
  it("passed and failed come from the result, with the duration", () => {
    const done = job({
      state: "succeeded",
      durationMs: 192_000,
      result: { status: "passed", passed: 40, failed: 0, skipped: 0 },
    });
    assert.deepEqual(endingOf(done, [], LINK), {
      line: `Passed · 40 passed in 3m 12s · ${LINK}`,
      stream: "out",
      code: 0,
    });
    assert.deepEqual(
      endingOf(
        {
          ...done,
          result: { status: "failed", passed: 38, failed: 2, skipped: 0 },
        },
        [],
        LINK,
      ),
      {
        line: `Failed · 2 failed, 38 passed in 3m 12s · ${LINK}`,
        stream: "out",
        code: 1,
      },
    );
  });

  it("falls back to the runner's count before the result is there", () => {
    const done = job({
      state: "succeeded",
      durationMs: 60_000,
      progress: { started: 3, passed: 2, failed: 1, total: 3 },
    });
    assert.equal(endingOf(done, [], LINK).code, 1);
  });

  it("a run that didn't finish is exit 3 on stderr, in the board's words", () => {
    const end = (over: Partial<JobView>) => endingOf(job(over), [], LINK);
    assert.deepEqual(end({ state: "missed" }), {
      line: `No runner came online in 6 hours, so the run was marked missed. ${LINK}`,
      stream: "err",
      code: 3,
    });
    assert.equal(
      end({ state: "lost" }).line,
      `No runner finished this run. ${LINK}`,
    );
    assert.equal(
      end({
        state: "cancelled",
        cancelRequestedByName: "Sam de Groot",
        cancelRequestedAt: at(11, 17, 14, 4),
        progress: { started: 13, passed: 12, failed: 0, total: 40 },
      }).line,
      `Cancelled by Sam de Groot at 14:04, after 12 of 40 tests. ${LINK}`,
    );
    assert.equal(
      end({
        state: "timed_out",
        timeoutSeconds: 1800,
        progress: { started: 32, passed: 29, failed: 2, total: 40 },
      }).line,
      `Stopped after 30 minutes, its limit. 31 of 40 tests finished. ${LINK}`,
    );
  });

  it("a job the runner could not run says the runner's message", () => {
    const ending = endingOf(
      job({ state: "failed", failureKind: "install" }),
      [{ kind: "failed", detail: { message: "npm ci failed" } }],
      LINK,
    );
    assert.deepEqual(ending, {
      line: `npm ci failed ${LINK}`,
      stream: "err",
      code: 3,
    });
  });
});
