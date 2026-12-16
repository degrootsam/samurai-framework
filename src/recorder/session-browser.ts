import logger from "../logger/index.js";
import { loadSpecs } from "../runner/select.js";
import { effectiveUse } from "../runner/use-options.js";
import type { GroupUse } from "../types/config.js";

export {
  launchRecordingBrowser,
  prepareRecordingBrowser,
} from "../runner/launch-browser.js";

/** A test the spec file already has */
export interface ExistingTest {
  /** The spec file, absolute */
  file: string;
  /** The test's full name */
  name: string;
}

/**
 * The `use` options a recording's browser gets, as a run would give them: config `use`, then the environment's,
 * then, for a test the file already has, its `test.use()` calls. No group: a recording is not for one. A spec that
 * cannot be loaded (or does not register the test) records with the config's and environment's options, and says so.
 */
export async function recordingUse(test?: ExistingTest): Promise<GroupUse> {
  if (test === undefined) return effectiveUse();
  try {
    const { all } = await loadSpecs([test.file]);
    const found = all.find(({ name }) => name === test.name);
    if (found) return await effectiveUse(found);
    logger.warn(
      `The spec file does not register "${test.name}": recording without its test.use() options`,
    );
  } catch (err) {
    logger.warn(
      `The spec file could not be loaded: recording without its test.use() options (${err instanceof Error ? err.message : String(err)})`,
    );
  }
  return effectiveUse();
}
