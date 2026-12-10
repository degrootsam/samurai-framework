import { statSync } from "node:fs";
import { glob } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "../project/index.js";
import { choices } from "./ask.js";
import type { Io } from "./io.js";

/** How many spec files an error lists */
const LISTED = 10;

const posix = (file: string) => file.split(path.sep).join("/");
const isFile = (file: string) =>
  statSync(file, { throwIfNoEntry: false })?.isFile() === true;

/** The project's spec files, relative to the working directory, with `/` separators, sorted */
export async function specFiles(): Promise<string[]> {
  const { srcDir } = await loadConfig();
  const found: string[] = [];
  for await (const file of glob("**/*.spec.ts", { cwd: srcDir }))
    found.push(posix(path.relative(process.cwd(), path.join(srcDir, file))));
  return found.sort();
}

/**
 * The spec files that `samurai run <file>...` names: each is the path of a file, or a part of the path of one or
 * more spec files (in any case). A name that matches nothing is an error: running every test instead would surprise.
 */
export async function matchSpecs(names: readonly string[]): Promise<string[]> {
  const specs = await specFiles();
  const matched = new Set<string>();
  for (const name of names) {
    if (isFile(name)) {
      matched.add(posix(path.relative(process.cwd(), path.resolve(name))));
      continue;
    }
    const part = posix(path.normalize(name)).toLowerCase();
    const found = specs.filter((spec) => spec.toLowerCase().includes(part));
    if (found.length === 0) {
      const more = specs.length - LISTED;
      throw new Error(
        `No spec file matches "${name}". ${
          specs.length === 0
            ? "The project has none."
            : `Spec files:\n${specs
                .slice(0, LISTED)
                .map((spec) => `  ${spec}`)
                .join("\n")}${more > 0 ? `\n  and ${more} more` : ""}`
        }`,
      );
    }
    for (const spec of found) matched.add(spec);
  }
  return [...matched];
}

/**
 * The spec file to write into that `name` stands for: a path, or the name of a spec without `.spec.ts`. Only a whole
 * name counts, so `login` never writes into `relogin.spec.ts`; a name no spec has is a new one in the test folder.
 */
export async function specToWrite(name: string, io: Io): Promise<string> {
  if (name.endsWith(".ts") || isFile(name)) return name;
  const file = `${posix(path.normalize(name))}.spec.ts`;
  const found = (await specFiles()).filter(
    (spec) => spec === file || spec.endsWith(`/${file}`),
  );
  if (found.length > 1) {
    if (io.ask) return io.ask.select("Which spec file?", choices(found));
    throw new Error(
      `"${name}" is the name of ${found.length} spec files; give the path:\n${found.map((spec) => `  ${spec}`).join("\n")}`,
    );
  }
  if (found.length === 1) return found[0]!;
  const { srcDir } = await loadConfig();
  return posix(path.relative(process.cwd(), path.join(srcDir, file)));
}
