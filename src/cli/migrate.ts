import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { OLD_PACKAGE_NAME, PACKAGE_NAME } from "../project/index.js";
import { frameworkVersion } from "./version.js";

/** Folders that hold no source of the project, wherever they are */
const SKIPPED_ANYWHERE = new Set(["node_modules", ".git"]);
/** Folders SAMURAI or a build writes at the project's root; deeper, a folder of that name can hold specs (`tests/browsers`) */
const SKIPPED_AT_ROOT = new Set(["result", "logs", "browsers", "dist"]);
const SOURCE_FILE = /\.(?:[cm]?[jt]s|tsx|jsx)$/;

const escaped = OLD_PACKAGE_NAME.replace(/[/.]/g, "\\$&");
/** The old name as a dependency in package.json, with its range: `"@itmetsam/samurai-framework": "^0.22.0"` */
const DEPENDENCY = new RegExp(`"${escaped}"(\\s*:\\s*)"[^"]*"`, "g");
/** The old name inside a module specifier, with or without a subpath */
const SPECIFIER = new RegExp(`(["'\`])${escaped}(?=[/"'\`])`, "g");

function sourceFiles(dir: string, atRoot = true): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const skipped =
        SKIPPED_ANYWHERE.has(entry.name) ||
        (atRoot && SKIPPED_AT_ROOT.has(entry.name));
      if (!skipped)
        files.push(...sourceFiles(path.join(dir, entry.name), false));
    } else if (entry.isFile() && SOURCE_FILE.test(entry.name))
      files.push(path.join(dir, entry.name));
  }
  return files;
}

/** The files the move changes, package.json first, with the text each gets */
function changes(root: string): { file: string; text: string }[] {
  const found: { file: string; text: string }[] = [];
  const check = (file: string, next: (text: string) => string) => {
    const before = readFileSync(path.join(root, file), "utf8");
    const text = next(before);
    if (text !== before) found.push({ file, text });
  };
  if (existsSync(path.join(root, "package.json")))
    check("package.json", (text) =>
      text.replace(
        DEPENDENCY,
        (_, colon: string) =>
          `"${PACKAGE_NAME}"${colon}"^${frameworkVersion()}"`,
      ),
    );
  const sources = sourceFiles(root).map((file) => path.relative(root, file));
  for (const file of sources.sort())
    check(file, (text) =>
      text.replace(SPECIFIER, (_, quote: string) => quote + PACKAGE_NAME),
    );
  return found;
}

/** The files `migrateProject` would change, relative to the project folder; changes nothing */
export function filesToMigrate(dir: string): string[] {
  return changes(path.resolve(dir)).map(({ file }) => file);
}

/**
 * Moves a project from the framework's old npm name to its new one: the dependency in package.json (at this version's
 * range) and every import of it in the project's source files. Only those strings change; every other byte stays.
 * Returns the files it changed, relative to the project folder
 */
export function migrateProject(dir: string): string[] {
  const root = path.resolve(dir);
  const found = changes(root);
  for (const { file, text } of found)
    writeFileSync(path.join(root, file), text);
  return found.map(({ file }) => file);
}
