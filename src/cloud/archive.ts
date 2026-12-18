import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";

/** What the cloud takes in a snapshot, at most */
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

/** The parts of a path a snapshot never holds: the cloud refuses them too, this only saves the trip */
const BLOCKED_PARTS = new Set([".git", "node_modules"]);
const BLOCKED_ROOTS = new Set(["result", "logs", "samurai", "browsers"]);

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
    (parts.length > 1 && BLOCKED_ROOTS.has(parts[0]!.toLowerCase())) ||
    /^\.env($|\.)/i.test(parts[parts.length - 1]!)
  );
}

/** Every file a publish holds, and what it left out (the person's `.samuraiignore` counts) */
export async function collectProject(
  root: string,
  excludes: string[] = [],
): Promise<{ files: ProjectFile[]; skipped: string[] }> {
  const files: ProjectFile[] = [];
  const skipped: string[] = [];
  const walk = async (dir: string, parts: string[]) => {
    for (const entry of (await readdir(dir)).sort()) {
      const path = join(dir, entry);
      const here = [...parts, entry];
      if (isBlocked(here, excludes)) {
        skipped.push(here.join("/"));
        continue;
      }
      const stat = await lstat(path);
      if (stat.isDirectory()) await walk(path, here);
      else if (stat.isFile())
        files.push({
          path: here.join("/"),
          full: path,
          executable: (stat.mode & 0o111) !== 0,
        });
      else skipped.push(`${here.join("/")} (not a regular file)`);
    }
  };
  await walk(root, []);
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

/** One ustar entry; a path over 100 bytes is split at a slash into the name and prefix fields (up to 255 bytes in all) */
export function tarEntry(
  path: string,
  body: Uint8Array,
  executable: boolean,
): Buffer[] {
  const header = Buffer.alloc(512);
  let name = path;
  let prefix = "";
  if (Buffer.byteLength(path) > 100) {
    for (
      let at = path.lastIndexOf("/");
      at > 0;
      at = path.lastIndexOf("/", at - 1)
    ) {
      if (
        Buffer.byteLength(path.slice(0, at)) <= 155 &&
        Buffer.byteLength(path.slice(at + 1)) <= 100
      ) {
        prefix = path.slice(0, at);
        name = path.slice(at + 1);
        break;
      }
    }
    if (prefix === "") throw new Error(`The path is too long: ${path}`);
  }
  header.write(name, 0, 100, "utf8");
  header.write(
    `${(executable ? 0o755 : 0o644).toString(8).padStart(7, "0")}\0`,
    100,
  );
  header.write("0000000\0", 108);
  header.write("0000000\0", 116);
  header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write("00000000000\0", 136);
  header.write("        ", 148);
  header.write("0", 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  if (prefix) header.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return [
    header,
    Buffer.from(body),
    Buffer.alloc((512 - (body.length % 512)) % 512),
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
