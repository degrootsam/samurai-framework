/**
 * What this framework can do, as plain data. The SAMURAI app reads it from a project's own copy
 * of the framework to know which features that copy supports, so it asks instead of guessing.
 * Imports nothing, so it is cheap to load; a key that is missing means the copy is too old to
 * support it. Every value must survive `JSON.stringify`.
 */
export const CAPABILITIES = {
  /** Test groups: a group name on a test and running one group. */
  groups: true,
  /** The toolbar the recorder shows in the page it records. */
  recorderToolbar: true,
  /** The recorder writing its recording to files in the project. */
  recorderFiles: true,
  /** The flows contract version; a test keeps it equal to `FLOWS_API`. */
  flowsApi: 3,
  /** Steps that flows can run, including project steps made with `defineStep`. */
  flowSteps: true,
  /** Browsers the framework downloads and manages itself. */
  managedBrowsers: true,
  /** Modifiers on tests, such as `skip`, `only` and `fixme`. */
  modifiers: true,
  /** A reason given with a skipped test, shown in the results. */
  skipReason: true,
  /** An id and a relative file on each test `listTests` finds, the same ids the groups use. */
  testIds: true,
  /** `loadConfig` from `./project`: the config with every default applied, the way a run uses it. */
  resolvedConfig: true,
  /** `loadConfig({ written: true })`: the config as written next to the resolved one, and `writtenConfig`. */
  writtenConfig: true,
  /** The recorder's first `onStatus` call, `{ state: "recording", toolbar }`, right after it starts, and a `RecordResult` with every field always present. */
  recorderStartStatus: true,
  /** `outputDir` on `runTests` and `runFlowInProject`: a folder per run for the report and the screenshots. */
  outputDir: true,
  /**
   * `runFlowInProject`'s `outputDir` gives each node its own folder. Version 2: one per browser run,
   * `<browser>/nodes/<node id>/`, and screenshot paths in a node's results are relative to `outputDir`.
   */
  flowNodeFolders: 2,
  /** `nodeFolder(nodeId, browser)` from `./flows/run`: a flow node's folder under `outputDir` (version 2 takes the browser). */
  nodeFolder: 2,
  /**
   * Assertion matchers in the framework and the step codec. Version 2: `toBeHidden`, `toBeEnabled`, `toBeChecked`,
   * `toHaveClass` and `toHaveCSS`. Version 3 adds `toBeFocused`, `toBeDisabled`, `toBeEditable`, `toBeAttached`,
   * `toBeInViewport`, `toBeEmpty`, `toHaveId`, `toHaveAccessibleName` and `toHaveAccessibleDescription` to the codec.
   */
  assertionMatchers: 3,
  /** `expect(page).toHaveURL` and `toHaveTitle`, and the `expectPage` step in the step codec. */
  pageAssertions: true,
  /**
   * Test inputs and outputs: `test()` options `{ inputs, outputs }`, the `inputs` / `outputs` fixtures, `{ output }` on
   * `fill` and the text checks, `inputs` / `outputs` on results and `listTests`, the codec's `saveOutput` step and
   * `declare` edit, and the recorder toolbar's Save as output and Insert → input.
   */
  testInputsOutputs: true,
  /** A flow runs once per browser: `browser` on every flow event, `flow-done`, `runFlowInProject` resolving to `FlowRunResult`. */
  flowPerBrowser: true,
  /** The codec's `check`, `uncheck`, `selectOption`, `hover`, `dblclick` and `clear` steps. */
  actionSteps: true,
  /**
   * The codec's locator forms: `exact` and RegExp text and name, `getByPlaceholder` / `getByAltText` / `getByTitle`, the
   * `getByRole` options `level`, `checked`, `pressed`, `expanded`, `selected`, `disabled` and `includeHidden`, and the
   * `nth`, `first`, `last` and `filter({ hasText })` calls. `LocatorCall.text` and `.name` can be a RegExp.
   */
  locatorForms: true,
  /** The recorder writes a `check` / `uncheck` for a checkbox or radio click and a `selectOption` for a `<select>` choice. */
  recorderActionSteps: true,
  /** The `./agent` entry point: `runAgent` and `samurai generate` (needs the optional packages `ai` and `zod`). */
  aiAgent: true,
  /**
   * A step limited to some browsers: the codec reads and writes a step's `browsers` as `if (browserName === …) { … }`,
   * results list `skippedSteps`, and the agent's `act` and `expect` take `browsers`.
   */
  stepBrowsers: true,
  /** `runFlowInProject`'s `notStarted`: Test and Group nodes of the listed tests fail with a message without starting. */
  flowNotStarted: true,
} as const;

/** The shape of {@link CAPABILITIES}. */
export type Capabilities = typeof CAPABILITIES;
