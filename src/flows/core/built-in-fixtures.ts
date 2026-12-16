/** The fixtures every test gets from the framework; a custom fixture of one of these names replaces it */
export const BUILT_IN_FIXTURES: ReadonlySet<string> = new Set([
  "page",
  "browser",
  "browserName",
  "workerIndex",
  "env",
  "secrets",
  "inputs",
  "outputs",
  "context",
  "baseURL",
  "request",
  "testInfo",
  "isMobile",
  "hasTouch",
]);
