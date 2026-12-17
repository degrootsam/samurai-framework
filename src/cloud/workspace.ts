import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { ProjectFile } from "./archive.js";

/** The folder of a publish that carries a workspace member's workspace (its lockfile, root package.json and settings, the other members' package.json) */
export const WORKSPACE_DIR = ".samurai-workspace";

/*
 * A project inside a workspace (a monorepo) has no lockfile of its own: its workspace's root has it. The snapshot then carries what a
 * frozen install needs under WORKSPACE_DIR, at their places relative to the workspace root: the lockfile, the root package.json and the
 * managers' settings, the package.json of every other member, and `workspace.json` with the project's place. The runner puts the
 * workspace back around the project.
 */

const LOCKFILES = [
  "npm-shrinkwrap.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "yarn.lock",
];
/** The root's settings a frozen install reads (`.pnpmfile.cjs` is hashed into pnpm's lockfile) */
const SETTINGS = [
  ".npmrc",
  ".yarnrc",
  ".yarnrc.yml",
  "pnpm-workspace.yaml",
  ".pnpmfile.cjs",
  "bunfig.toml",
];
/** Folders the lockfile can point into: Yarn's own copy and plugins, and patches of dependencies */
const FOLDERS = [".yarn/releases", ".yarn/plugins", ".yarn/patches", "patches"];
const SKIPPED = new Set(["node_modules", ".git"]);
/** A line of a settings file that holds a credential; one that names a variable (`${NPM_TOKEN}`) is kept */
const CREDENTIAL =
  /(_auth|_authToken|_password|npmAuthToken|npmAuthIdent|npmPassword)\s*[=:]\s*(?!["']?\$\{)/i;

const hasLockfile = (dir: string) =>
  LOCKFILES.some((f) => existsSync(join(dir, f)));

/** The workspace root above the project: the nearest folder with a lockfile, up to the repository root. None when the project has its own */
function workspaceRoot(projectDir: string): string | undefined {
  if (hasLockfile(projectDir)) return undefined;
  for (let at = projectDir; ;) {
    if (existsSync(join(at, ".git"))) return undefined;
    const up = dirname(at);
    if (up === at) return undefined;
    at = up;
    if (hasLockfile(at)) return at;
  }
}

/** The member globs of a workspace: package.json `workspaces` (a list, or Yarn's `{ packages }`) and pnpm-workspace.yaml `packages` */
async function memberGlobs(root: string): Promise<string[]> {
  const globs: string[] = [];
  try {
    const pkg = JSON.parse(
      await readFile(join(root, "package.json"), "utf8"),
    ) as { workspaces?: unknown };
    const ws = pkg.workspaces;
    const list = Array.isArray(ws)
      ? ws
      : ws && typeof ws === "object"
        ? (ws as { packages?: unknown }).packages
        : undefined;
    if (Array.isArray(list))
      globs.push(...list.filter((g): g is string => typeof g === "string"));
  } catch {
    // no package.json at the root, or not JSON: no members from it
  }
  const yaml = await readFile(join(root, "pnpm-workspace.yaml"), "utf8").catch(
    () => "",
  );
  const block =
    /^packages:\s*\n((?:[ \t]+-.*\n?|[ \t]*#.*\n?|[ \t]*\n)*)/m.exec(yaml)?.[1];
  for (const line of block?.split("\n") ?? []) {
    const item = /^\s*-\s*["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line)?.[1];
    if (item) globs.push(item);
  }
  return globs;
}

/** A workspace glob (`packages/*`, `apps/**`, `tools/e2e`) as a test of a folder's place */
export function globTest(glob: string): RegExp {
  const body = glob
    .replace(/^\.\//, "")
    .replace(/\/+$/, "")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "\u0001")
    .replace(/\/\*\*$/, "\u0002")
    .replace(/\*\*/g, "\u0003")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0001/g, "(?:[^/]+/)*")
    .replace(/\u0002/g, "(?:/[^/]+)*")
    .replace(/\u0003/g, ".*");
  return new RegExp(`^${body}$`);
}

/** The folders of the workspace (relative, with `/`) that hold a package.json and match its member globs */
async function members(root: string): Promise<string[]> {
  const globs = await memberGlobs(root);
  const include = globs.filter((g) => !g.startsWith("!")).map(globTest);
  const exclude = globs
    .filter((g) => g.startsWith("!"))
    .map((g) => globTest(g.slice(1)));
  const found: string[] = [];
  const walk = async (dir: string, rel: string, depth: number) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(
      () => [],
    )) {
      if (!entry.isDirectory() || SKIPPED.has(entry.name)) continue;
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (
        include.some((t) => t.test(path)) &&
        !exclude.some((t) => t.test(path)) &&
        existsSync(join(dir, entry.name, "package.json"))
      )
        found.push(path);
      if (depth < 6) await walk(join(dir, entry.name), path, depth + 1);
    }
  };
  if (include.length > 0) await walk(root, "", 0);
  return found.sort();
}

/** Every file under a folder of the root, relative to the root */
async function filesUnder(root: string, folder: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (rel: string) => {
    for (const entry of await readdir(join(root, rel), {
      withFileTypes: true,
    }).catch(() => [])) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) out.push(path);
    }
  };
  await walk(folder);
  return out;
}

const file = (path: string, full: string, body?: Buffer): ProjectFile => ({
  path: `${WORKSPACE_DIR}/${path}`,
  full,
  executable: false,
  ...(body && { body }),
});

/**
 * What a member's snapshot carries of its workspace, as files of the publish (the person sees them in what it changes). None when the
 * project has its own lockfile, has none above it, or is not one of the workspace's members. Settings lose the lines that hold a
 * credential: a token on this computer never travels.
 */
export async function workspaceFiles(
  projectDir: string,
): Promise<ProjectFile[]> {
  const root = workspaceRoot(projectDir);
  if (!root) return [];
  const own = relative(root, projectDir).split(sep).join("/");
  const all = await members(root);
  if (!all.includes(own)) return [];
  const out: ProjectFile[] = [];
  for (const name of [...LOCKFILES, "package.json"])
    if (existsSync(join(root, name))) out.push(file(name, join(root, name)));
  for (const name of SETTINGS) {
    const full = join(root, name);
    if (!existsSync(full)) continue;
    const text = await readFile(full, "utf8");
    const kept = text
      .split("\n")
      .filter((line) => !CREDENTIAL.test(line))
      .join("\n");
    out.push(file(name, full, kept === text ? undefined : Buffer.from(kept)));
  }
  for (const folder of FOLDERS)
    for (const path of await filesUnder(root, folder))
      out.push(file(path, join(root, path)));
  for (const member of all)
    if (member !== own)
      out.push(
        file(`${member}/package.json`, join(root, member, "package.json")),
      );
  out.push(
    file(
      "workspace.json",
      join(root, "package.json"),
      Buffer.from(`${JSON.stringify({ project: own })}\n`),
    ),
  );
  return out;
}
