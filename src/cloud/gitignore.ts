import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

/*
 * The .gitignore files a publish honours: what git leaves out of the repository is not a test source either (a CI checkout does not have
 * it). The project's own .gitignore files, at every level, and those of the folders above it up to the repository root. Git's syntax:
 * `#` comments, `!` to take a path back, a trailing `/` for folders only, a `/` at the start or in the middle to anchor to the file's
 * folder, and `*`, `?`, `[...]` and `**`.
 */

interface Rule {
  regex: RegExp;
  negate: boolean;
  dirOnly: boolean;
  /** Matched against the whole path from the file's folder; otherwise against the last part only */
  anchored: boolean;
}

/** One .gitignore and where it stands: its rules see a path as `prefix` + the path without its first `strip` parts */
export interface IgnoreFile {
  rules: Rule[];
  prefix: string;
  strip: number;
}

/** A glob of a .gitignore as a regular expression of the whole path */
function globRegex(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "\\" && i + 1 < glob.length) out += escape(glob[++i]!);
    else if (c === "*" && glob[i + 1] === "*") {
      const atStart = i === 0 || glob[i - 1] === "/";
      const atEnd = i + 2 === glob.length;
      if (atStart && glob[i + 2] === "/") {
        out += "(?:.*/)?";
        i += 2;
      } else if (atStart && atEnd) {
        out += ".*";
        i += 1;
      } else {
        out += "[^/]*";
        i += 1;
      }
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "[") {
      const end = glob.indexOf("]", i + 2);
      if (end === -1) out += "\\[";
      else {
        const body = glob.slice(i + 1, end).replace(/^!/, "^");
        out += `[${body.replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else out += escape(c);
  }
  return new RegExp(`^${out}$`);
}

const escape = (c: string) => c.replace(/[.+^${}()|[\]\\*?]/g, "\\$&");

/** The rules of a .gitignore's text */
function gitignoreRules(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/(?<!\\)\s+$/, "");
    if (line === "" || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    if (negate) line = line.slice(1);
    if (line.startsWith("\\#") || line.startsWith("\\!")) line = line.slice(1);
    const dirOnly = line.endsWith("/");
    line = line.replace(/\/+$/, "");
    if (line === "") continue;
    const anchored = line.includes("/");
    line = line.replace(/^\//, "");
    rules.push({ regex: globRegex(line), negate, dirOnly, anchored });
  }
  return rules;
}

/** Whether one .gitignore leaves the path out (true), takes it back (false), or says nothing about it (undefined) */
function verdict(
  file: IgnoreFile,
  parts: string[],
  isDir: boolean,
): boolean | undefined {
  const own = parts.slice(file.strip).join("/");
  const path = file.prefix ? `${file.prefix}/${own}` : own;
  const name = parts[parts.length - 1]!;
  let result: boolean | undefined;
  for (const rule of file.rules) {
    if (rule.dirOnly && !isDir) continue;
    if (rule.regex.test(rule.anchored ? path : name)) result = !rule.negate;
  }
  return result;
}

/** Whether the .gitignore files, the outer ones first, leave a path of the project out */
export function gitIgnored(
  files: IgnoreFile[],
  parts: string[],
  isDir: boolean,
): boolean {
  let ignored = false;
  for (const file of files) ignored = verdict(file, parts, isDir) ?? ignored;
  return ignored;
}

const readRules = (dir: string) =>
  readFile(join(dir, ".gitignore"), "utf8").then(gitignoreRules, () => []);

/** The .gitignore of a folder of the project (`parts` from the project root), or none */
export async function folderIgnore(
  dir: string,
  parts: string[],
): Promise<IgnoreFile | undefined> {
  const rules = await readRules(dir);
  return rules.length > 0
    ? { rules, prefix: "", strip: parts.length }
    : undefined;
}

/** The .gitignore files of the folders above the project, the outermost first, up to the repository root; none outside a repository */
export async function outerIgnores(root: string): Promise<IgnoreFile[]> {
  const above: string[] = [];
  for (let at = root; !existsSync(join(at, ".git"));) {
    const up = dirname(at);
    if (up === at) return [];
    above.unshift(up);
    at = up;
  }
  const files: IgnoreFile[] = [];
  for (const dir of above) {
    const rules = await readRules(dir);
    const prefix = relative(dir, root).split(sep).join("/");
    if (rules.length > 0) files.push({ rules, prefix, strip: 0 });
  }
  return files;
}
