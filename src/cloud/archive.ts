import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import {
  folderIgnore,
  gitIgnored,
  outerIgnores,
  type IgnoreFile,
} from "./gitignore.js";

/** What the cloud takes in a snapshot, at most */
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

/** The parts of a path a snapshot never holds: the cloud refuses them too, this only saves the trip */
const BLOCKED_PARTS = new Set([".git", "node_modules"]);
const BLOCKED_ROOTS = new Set(["result", "logs", "samurai", "browsers"]);
/** Package managers' caches, which a CI job often keeps inside the project (GitLab caches only paths there): never test sources */
const CACHE_PARTS = new Set([".cache", ".npm", ".pnpm-store"]);
const CACHE_PATHS = /(^|\/)\.yarn\/(cache|unplugged)(\/|$)/i;

/** The file of paths the person leaves out of a publish, at the project's root (one per line, `#` for a comment) */
const IGNORE_FILE = ".samuraiignore";

export interface ProjectFile {
  /** Relative to the project, with `/` */
  path: string;
  full: string;
  executable: boolean;
  /** The bytes to publish when they are not the file's own (a settings file without its credentials, workspace.ts) */
  body?: Buffer;
}

export interface ManifestEntry {
  path: string;
  size: number;
  sha256: string;
}

export const sha256 = (data: Uint8Array | string) =>
  createHash("sha256").update(data).digest("hex");

/** The paths of a `.samuraiignore`: a file or a folder (a trailing slash is fine), relative to the project */
export function ignoreRules(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => line.replace(/^\.\//, "").replace(/\/+$/, ""));
}

/** Whether a path (as its parts) stays out of the snapshot, by the cloud's rules and the person's own */
export function isBlocked(parts: string[], excludes: string[]): boolean {
  const path = parts.join("/");
  return (
    excludes.some((e) => path === e || path.startsWith(`${e}/`)) ||
    parts.some((p) => BLOCKED_PARTS.has(p.toLowerCase())) ||
    parts.some((p) => CACHE_PARTS.has(p.toLowerCase())) ||
    CACHE_PATHS.test(path) ||
    (parts.length > 1 && BLOCKED_ROOTS.has(parts[0]!.toLowerCase())) ||
    /^\.env($|\.)/i.test(parts[parts.length - 1]!)
  );
}

/** Every file a publish holds, and what it left out (the person's `.samuraiignore` and the `.gitignore` files count) */
export async function collectProject(
  root: string,
  excludes: string[] = [],
): Promise<{ files: ProjectFile[]; skipped: string[] }> {
  const files: ProjectFile[] = [];
  const skipped: string[] = [];
  const walk = async (dir: string, parts: string[], ignores: IgnoreFile[]) => {
    const own = await folderIgnore(dir, parts);
    const here = own ? [...ignores, own] : ignores;
    for (const entry of (await readdir(dir)).sort()) {
      const path = join(dir, entry);
      const entryParts = [...parts, entry];
      const name = entryParts.join("/");
      // A blocked folder is never opened: what is inside it (a cache's long paths) does not matter
      if (isBlocked(entryParts, excludes)) {
        skipped.push(name);
        continue;
      }
      const stat = await lstat(path);
      if (gitIgnored(here, entryParts, stat.isDirectory())) skipped.push(name);
      else if (stat.isDirectory()) await walk(path, entryParts, here);
      else if (stat.isFile())
        files.push({
          path: name,
          full: path,
          executable: (stat.mode & 0o111) !== 0,
        });
      else skipped.push(`${name} (not a regular file)`);
    }
  };
  await walk(root, [], await outerIgnores(root));
  return { files, skipped };
}

/** The ignore rules in the project's `.samuraiignore`; none when it has none */
export async function readIgnore(root: string): Promise<string[]> {
  try {
    return ignoreRules(await readFile(join(root, IGNORE_FILE), "utf8"));
  } catch {
    return [];
  }
}

/** A ustar header block */
function header(
  name: string,
  prefix: string,
  size: number,
  mode: number,
  type: string,
): Buffer {
  const block = Buffer.alloc(512);
  block.write(name, 0, 100, "utf8");
  block.write(`${mode.toString(8).padStart(7, "0")}\0`, 100);
  block.write("0000000\0", 108);
  block.write("0000000\0", 116);
  block.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  block.write("00000000000\0", 136);
  block.write("        ", 148);
  block.write(type, 156);
  block.write("ustar\0", 257);
  block.write("00", 263);
  if (prefix) block.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return block;
}

const padding = (size: number) => Buffer.alloc((512 - (size % 512)) % 512);

/** Where a path fits in ustar's name (100 bytes) and prefix (155 bytes) fields, split at a slash; undefined when it does not fit */
function ustarSplit(
  path: string,
): { name: string; prefix: string } | undefined {
  if (Buffer.byteLength(path) <= 100) return { name: path, prefix: "" };
  for (
    let at = path.lastIndexOf("/");
    at > 0;
    at = path.lastIndexOf("/", at - 1)
  )
    if (
      Buffer.byteLength(path.slice(0, at)) <= 155 &&
      Buffer.byteLength(path.slice(at + 1)) <= 100
    )
      return { name: path.slice(at + 1), prefix: path.slice(0, at) };
  return undefined;
}

/** A pax record: its length (counting itself), the key and the value */
function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(body);
  while (Buffer.byteLength(`${length}${body}`) !== length)
    length = Buffer.byteLength(`${length}${body}`);
  return `${length}${body}`;
}

/** One tar entry: ustar, and a pax header before it for a path that ustar's fields cannot hold */
export function tarEntry(
  path: string,
  body: Uint8Array,
  executable: boolean,
): Buffer[] {
  const mode = executable ? 0o755 : 0o644;
  const split = ustarSplit(path);
  const entry = [
    header(split?.name ?? path, split?.prefix ?? "", body.length, mode, "0"),
    Buffer.from(body),
    padding(body.length),
  ];
  if (split) return entry;
  const pax = Buffer.from(paxRecord("path", path));
  return [
    header("././@PaxHeader", "", pax.length, 0o644, "x"),
    pax,
    padding(pax.length),
    ...entry,
  ];
}

/** The files read once: their entries for the manifest, and their bytes for the archive */
export async function readFiles(
  files: ProjectFile[],
): Promise<{ file: ProjectFile; body: Buffer }[]> {
  return Promise.all(
    files.map(async (file) => ({
      file,
      body: file.body ?? (await readFile(file.full)),
    })),
  );
}

export const manifestOf = (
  read: { file: ProjectFile; body: Buffer }[],
): ManifestEntry[] =>
  read.map(({ file, body }) => ({
    path: file.path,
    size: body.length,
    sha256: sha256(body),
  }));

/** The .tar.zst of the files */
export function compress(read: { file: ProjectFile; body: Buffer }[]): Buffer {
  const parts: Buffer[] = [];
  for (const { file, body } of read)
    parts.push(...tarEntry(file.path, body, file.executable));
  parts.push(Buffer.alloc(1024));
  return zstdCompressSync(Buffer.concat(parts));
}

/** The folders (or files) that weigh most before compression, to say what to leave out when the archive is too big */
export function biggestParts(
  manifest: ManifestEntry[],
  count = 3,
): { name: string; bytes: number }[] {
  const sizes = new Map<string, number>();
  for (const f of manifest) {
    // A folder two levels deep says more than the top one ("fixtures/videos", not "fixtures")
    const parts = f.path.split("/");
    const key =
      parts.length > 2
        ? `${parts[0]}/${parts[1]}`
        : parts.length === 2
          ? parts[0]!
          : f.path;
    sizes.set(key, (sizes.get(key) ?? 0) + f.size);
  }
  return [...sizes]
    .map(([name, bytes]) => ({ name, bytes }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, count);
}
