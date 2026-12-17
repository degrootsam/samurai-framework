import {
  collectProject,
  compress,
  manifestOf,
  readFiles,
  readIgnore,
  sha256,
  type ManifestEntry,
  type ProjectFile,
} from "./archive.js";
import {
  buildDeclaration,
  type CiContext,
  type Declaration,
  type DeclaredFacts,
} from "./declaration.js";
import { workspaceFiles } from "./workspace.js";

/** A project's files as a publish holds them, read once: their bytes and their manifest */
export interface ReadProject {
  read: { file: ProjectFile; body: Buffer }[];
  manifest: ManifestEntry[];
}

/** Every file a publish of the project holds (its `.samuraiignore` counts), with the workspace a member needs, read once */
export async function readProject(dir: string): Promise<ReadProject> {
  const { files } = await collectProject(dir, await readIgnore(dir));
  // A workspace member's lockfile is at the workspace root: the snapshot carries it and the workspace's manifests
  const read = await readFiles([...files, ...(await workspaceFiles(dir))]);
  return { read, manifest: manifestOf(read) };
}

/** A version ready to publish: the archive, its SHA-256 (its address in the cloud) and the declaration that goes with it */
export interface PackedProject {
  archive: Buffer;
  sha: string;
  declaration: Declaration;
}

/**
 * Packs a project for a publish: the `.tar.zst` of its files and what the publish declares about it.
 * @param dir the project folder
 * @param facts what its config and its tests hold
 * @param ci where the version comes from in CI, sent with it when given
 */
export async function packProject(
  dir: string,
  facts: DeclaredFacts,
  ci?: CiContext,
): Promise<PackedProject> {
  const { read, manifest } = await readProject(dir);
  const archive = compress(read);
  const declaration = buildDeclaration({
    archiveSize: archive.length,
    manifest,
    read,
    facts,
  });
  return {
    archive,
    sha: sha256(archive),
    declaration: { ...declaration, ...(ci && { ci }) },
  };
}
