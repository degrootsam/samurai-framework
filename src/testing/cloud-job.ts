import type { JobView } from "../cloud/index.js";

/** A job as the cloud answers it, queued by default, for the tests of `samurai cloud` */
export const job = (over: Partial<JobView> = {}): JobView => ({
  id: "j1",
  state: "queued",
  hosted: false,
  runId: "4833",
  runner: null,
  position: 1,
  waitingFor: null,
  hostedWait: null,
  cancelRequestedByName: null,
  cancelRequestedAt: null,
  startedAt: null,
  finishedAt: null,
  timeoutSeconds: 1800,
  progress: null,
  failureKind: null,
  durationMs: null,
  result: null,
  ...over,
});
