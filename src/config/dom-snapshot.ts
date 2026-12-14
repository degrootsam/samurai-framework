import type { DomSnapshotMode, SamuraiTestConfig } from "../types/config.js";

const MODES: readonly DomSnapshotMode[] = [
  "off",
  "on-failure",
  "retain-on-failure",
  "each-step",
];

/** What a run does about DOM snapshots */
export interface DomSnapshotSettings {
  mode: DomSnapshotMode;
  /** CSS selectors of what is left out of a snapshot */
  mask: string[];
}

function modeOf(value: unknown, where: string): DomSnapshotMode {
  if (MODES.includes(value as DomSnapshotMode)) return value as DomSnapshotMode;
  throw new Error(
    `${where} must be one of ${MODES.map((mode) => `"${mode}"`).join(", ")}, got "${String(value)}"`,
  );
}

/** Checks the `domSnapshot` key of a config. Throws an Error that names the key */
export function validateDomSnapshotConfig(config: SamuraiTestConfig): void {
  const value = config.domSnapshot;
  if (value === undefined) return;
  if (typeof value !== "object" || value === null) {
    modeOf(value, "domSnapshot");
    return;
  }
  if (value.mode !== undefined) modeOf(value.mode, "domSnapshot.mode");
  const { mask } = value;
  if (
    mask !== undefined &&
    !(Array.isArray(mask) && mask.every((item) => typeof item === "string"))
  )
    throw new Error("domSnapshot.mask must be a list of CSS selectors");
}

/**
 * When a run keeps DOM snapshots, and what it leaves out: `SAMURAI_DOM_SNAPSHOT` (one of the modes) wins over the
 * config's `domSnapshot`; not set, a failed test keeps one.
 */
export function domSnapshotSettings(
  value: SamuraiTestConfig["domSnapshot"],
  env: Partial<NodeJS.ProcessEnv> = process.env,
): DomSnapshotSettings {
  const fromConfig = typeof value === "object" ? value.mode : value;
  const fromEnv = env.SAMURAI_DOM_SNAPSHOT?.trim();
  return {
    mode: fromEnv
      ? modeOf(fromEnv, "SAMURAI_DOM_SNAPSHOT")
      : (fromConfig ?? "on-failure"),
    mask: typeof value === "object" ? [...(value.mask ?? [])] : [],
  };
}

/** Whether the run takes a DOM snapshot after every step */
export const snapshotsSteps = (mode: DomSnapshotMode): boolean =>
  mode === "retain-on-failure" || mode === "each-step";
