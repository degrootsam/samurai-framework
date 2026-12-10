import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { OLD_PACKAGE_NAME, PACKAGE_NAME } from "../project/index.js";
import { frameworkVersion } from "./version.js";

/** Folders that are not the project's own source: installed packages, results, logs, browsers, build output */
const SKIPPED_DIRS = new Set([
  "node_modules",
  ".git",
  "result",
  "logs",
  "browsers",
  "dist",
]);
const SOURCE_FILE = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

const escaped = OLD_PACKAGE_NAME.replace(/[/.]/g, "\\$&");
/** The old name as a dependency in package.json, with its range: `"@itmetsam/samurai-framework": "^0.22.0"` */
const DEPENDENCY = new RegExp(`"${escaped}"(\\s*:\\s*)"[^"]*"`, "g");
/** The old name inside a module specifier, with or without a subpath */
const SPECIFIER = new RegExp(`(["'\`])${escaped}(?=[/"'\`])`, "g");

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name))
        files.push(...sourceFiles(path.join(dir, entry.name)));
    } else if (entry.isFile() && SOURCE_FILE.test(entry.name))
      files.push(path.join(dir, entry.name));
  }
  return files;
}

/** Writes `next` over `file` when it differs; true when it did */
function rewrite(file: string, next: (text: string) => string): boolean {
  const text = readFileSync(file, "utf8");
  const changed = next(text);
  if (changed === text) return false;
  writeFileSync(file, changed);
  return true;
}

/**
 * Moves a project from the framework's old npm name to its new one: the dependency in package.json (at this version's
 * range) and every import of it in the project's source files. Only those strings change; every other byte stays.
 * Returns the files it changed, relative to the project folder
 */
export function migrateProject(dir: string): string[] {
  const root = path.resolve(dir);
  const changed: string[] = [];
  const manifest = path.join(root, "package.json");
  try {
    if (
      rewrite(manifest, (text) =>
        text.replace(
          DEPENDENCY,
          (_, colon: string) =>
            `"${PACKAGE_NAME}"${colon}"^${frameworkVersion()}"`,
        ),
      )
    )
      changed.push("package.json");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  for (const file of sourceFiles(root))
    if (
      rewrite(file, (text) =>
        text.replace(SPECIFIER, (_, quote: string) => quote + PACKAGE_NAME),
      )
    )
      changed.push(path.relative(root, file));
  return changed;
}
