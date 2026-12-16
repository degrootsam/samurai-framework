import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { StorageState } from "../types/use.js";

/** Where `auth` fixtures keep their sessions, under the project folder; the folder ignores itself in git */
const SESSIONS_DIR = path.join(".samurai", "sessions");

/** The session file of fixture `name` in `environment`: `.samurai/sessions/<environment>/<name>.json` */
export const sessionFile = (
  projectDir: string,
  environment: string,
  name: string,
): string =>
  path.join(projectDir, SESSIONS_DIR, environment || "default", `${name}.json`);

/** The saved session in `file` when it is younger than `maxAgeMinutes`; none when it is missing, too old or unreadable */
export function readSession(
  file: string,
  maxAgeMinutes: number,
  now = Date.now(),
): StorageState | undefined {
  try {
    if (now - statSync(file).mtimeMs > maxAgeMinutes * 60_000) return undefined;
    const state: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof state === "object" && state !== null && !Array.isArray(state)
      ? (state as StorageState)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Saves `state` to `file` (a `use.storageState` file). The first save puts a `.gitignore` of `*` in the sessions
 * folder, so sessions never reach git while the rest of `.samurai` can.
 */
export function writeSession(
  projectDir: string,
  file: string,
  state: StorageState,
): void {
  const root = path.join(projectDir, SESSIONS_DIR);
  mkdirSync(path.dirname(file), { recursive: true });
  const ignore = path.join(root, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}
