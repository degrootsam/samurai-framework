import { MCP_PACKAGES } from "./agent-files.js";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { PACKAGE_NAME } from "../project/index.js";
import { quoted } from "./ask.js";
import { initProject } from "./init.js";
import type { Io } from "./io.js";
import type { ParsedCommandLine } from "./parse.js";
import { frameworkVersion } from "./version.js";

/** Runs a program in `cwd` with the terminal's input and output; its exit code */
export type RunProgram = (
  program: string,
  args: string[],
  cwd: string,
) => Promise<number>;

const runProgram: RunProgram = (program, args, cwd) =>
  new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd,
      stdio: "inherit",
      // npm, pnpm and yarn are .cmd files on Windows, which only a shell starts. The arguments are ours, never typed
      shell: process.platform === "win32" && program !== process.execPath,
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });

type Manager = "npm" | "pnpm" | "yarn" | "bun";

/** The package manager `samurai init` was started with (npx, bunx, pnpm dlx, ...) */
function managerOf(env: Io["env"]): Manager {
  const name = env.npm_config_user_agent?.split("/")[0];
  return name === "pnpm" || name === "yarn" || name === "bun" ? name : "npm";
}

/** The packages a project's own package.json (one that `init` did not write) lacks */
function missingPackages(folder: string): string[] {
  const manifest = JSON.parse(
    readFileSync(path.join(folder, "package.json"), "utf8"),
  ) as Record<string, Record<string, string> | undefined>;
  const has = (name: string) =>
    ["dependencies", "devDependencies"].some(
      (key) => manifest[key]?.[name] !== undefined,
    );
  return [
    ...(has(PACKAGE_NAME) ? [] : [`${PACKAGE_NAME}@${frameworkVersion()}`]),
    ...(has("tsx") ? [] : ["tsx"]),
    // What the `.mcp.json` it wrote starts
    ...Object.entries(MCP_PACKAGES).flatMap(([name, version]) =>
      has(name) ? [] : [`${name}@${/\d+/.exec(version)![0]}`],
    ),
  ];
}

/** The arguments of the package manager that install what the project needs */
function installArgs(manager: Manager, missing: string[]): string[] {
  if (missing.length === 0) return ["install"];
  return manager === "npm"
    ? ["install", "--save-dev", ...missing]
    : ["add", manager === "bun" ? "-d" : "-D", ...missing];
}

/** The `--url` of the site to test; a usage error when it is not one */
function siteOf(raw: string): string {
  const url = URL.parse(raw);
  if (url?.protocol !== "http:" && url?.protocol !== "https:")
    throw new Error(
      `--url: "${raw}" is not an address such as http://localhost:3000`,
    );
  return raw;
}

/**
 * `samurai init [folder]`: writes a project's files and, when a person says so or `--yes` is given, installs the
 * packages and the browser and runs the example test. Without either it says what to run next. Returns the exit code
 */
export async function initCommand(
  { values, positionals }: ParsedCommandLine,
  io: Io,
  run: RunProgram = runProgram,
): Promise<number> {
  const ask = values.yes ? undefined : io.ask;
  const folder =
    positionals[0] ??
    (await ask?.text("Which folder? (. is this one)", "my-tests", "accepts")) ??
    ".";
  const typedSite =
    values.url ??
    (await ask?.text(
      "Address of the site to test",
      "http://localhost:3000",
      "accepts",
    ));
  const site = typedSite === undefined ? undefined : siteOf(typedSite);

  const { written, skipped } = initProject(folder, site);
  for (const file of written) io.out(`created ${file}\n`);
  for (const file of skipped) io.out(`kept    ${file} (already there)\n`);

  const root = path.resolve(folder);
  const manager = managerOf(io.env);
  const args = installArgs(
    manager,
    skipped.includes("package.json") ? missingPackages(root) : [],
  );
  const go =
    values.yes === true ||
    ((await ask?.confirm("Install the packages and the browser now?")) ??
      false);
  const steps = [
    ...(root === process.cwd() ? [] : [`cd ${quoted(folder)}`]),
    `${manager} ${args.join(" ")}`,
    "npx samurai install",
    "npx samurai run",
  ];
  if (!go) {
    io.out(`\nNext:\n${steps.map((step) => `  ${step}\n`).join("")}`);
    return 0;
  }

  const bin = path.join(root, "node_modules", PACKAGE_NAME, "bin/samurai.mjs");
  if ((await run(manager, args, root)) !== 0 || !existsSync(bin)) {
    io.err(
      `The packages could not be installed. Run these yourself:\n${steps.map((step) => `  ${step}\n`).join("")}`,
    );
    return 1;
  }
  // The project's own copy does the rest, the one its specs import
  for (const command of ["install", "run"]) {
    const code = await run(process.execPath, [bin, command], root);
    if (code !== 0) return code;
  }
  io.out(
    `\nReady.${root === process.cwd() ? "" : ` Go to the folder with: cd ${quoted(folder)}`} Next: npx samurai record\n`,
  );
  return 0;
}
