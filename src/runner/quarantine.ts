import { readFile } from "node:fs/promises";
import path from "node:path";
import type { RegisteredTestCase } from "../types/test.js";
import { testId } from "./groups.js";

/** The project's list of quarantined tests, next to `samurai.config.ts` and committed with the tests */
export const QUARANTINE_FILE = "samurai.quarantine.json";

/** A test in quarantine: it still runs, and a failure of it does not fail the run */
interface QuarantinedTest {
  /** The test's id: its spec file relative to `srcDir`, `::`, its full name (as `samurai list --json` gives it) */
  id: string;
  /** When it was put in quarantine, as an ISO date */
  since?: string;
  /** Why */
  note?: string;
}

const fail = (reason: string): never => {
  throw new Error(`${QUARANTINE_FILE}: ${reason}`);
};

function checkEntry(entry: unknown, index: number): QuarantinedTest {
  const at = `tests[${index}]`;
  if (typeof entry !== "object" || entry === null || Array.isArray(entry))
    fail(`${at} must be an object with an "id"`);
  const { id, since, note } = entry as Record<string, unknown>;
  if (typeof id !== "string" || id === "")
    fail(
      `${at}.id must be the test's id, such as "login.spec.ts::Login > signs in"`,
    );
  if (since !== undefined && typeof since !== "string")
    fail(`${at}.since must be a date as text`);
  if (note !== undefined && typeof note !== "string")
    fail(`${at}.note must be text`);
  return entry as QuarantinedTest;
}

/** The ids in a quarantine file's text; throws, naming the file, for text that is not a valid list */
export function parseQuarantine(text: string): Set<string> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    fail(`not valid JSON (${(error as Error).message})`);
  }
  const tests = (data as { tests?: unknown } | null)?.tests;
  if (typeof data !== "object" || data === null || !Array.isArray(tests))
    fail(`must be an object with a "tests" array, such as { "tests": [] }`);
  return new Set(
    (tests as unknown[]).map((entry, i) => checkEntry(entry, i).id),
  );
}

/** The ids of the project's quarantined tests: none when the project has no quarantine file */
export async function readQuarantine(projectDir: string): Promise<Set<string>> {
  let text: string;
  try {
    text = await readFile(path.join(projectDir, QUARANTINE_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Set();
    throw error;
  }
  return parseQuarantine(text);
}

/** Whether a test of the run is in quarantine, by its id relative to `srcDir` */
export function quarantineCheck(
  ids: ReadonlySet<string>,
  srcDir: string,
): (test: RegisteredTestCase) => boolean {
  return (test) => ids.has(testId(path.relative(srcDir, test.file), test.name));
}
