#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Specs import the framework from their project. A global (or linked) samurai must run that same copy, or the specs
// register their tests in the project's copy and this one finds none
const own = realpathSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
);
// A project made before 0.23 has the framework under its old name. `migrate` is the command that moves such a project, so
// it always runs here: the project's older copy does not have it
const fromProject = createRequire(path.join(process.cwd(), "package.json"));
let local;
for (const name of [
  "@revektory/samurai-framework",
  "@itmetsam/samurai-framework",
]) {
  try {
    local = path.dirname(fromProject.resolve(`${name}/package.json`));
    break;
  } catch {
    local = undefined;
  }
}
if (
  local !== undefined &&
  realpathSync(local) !== own &&
  process.argv[2] !== "migrate"
) {
  // That copy's binary runs the command and exits
  await import(pathToFileURL(path.join(local, "bin/samurai.mjs")).href);
}

// Quiet the framework's console logging unless the caller asked for more; the log files keep everything
process.env.SAMURAI_LOG_LEVEL ??= "warn";

// Specs are TypeScript: let this process import them. tsx is an optional peer dependency of the package. These commands
// load no spec or config, and `init` and `migrate` run through npx, where nothing has installed tsx yet
const withoutTsx = new Set([
  "init",
  "migrate",
  "help",
  "--help",
  "-h",
  "--version",
  "-v",
]);
try {
  const { register } = await import("tsx/esm/api");
  register();
} catch (err) {
  if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err;
  if (!withoutTsx.has(process.argv[2])) {
    process.stderr.write(
      "samurai loads TypeScript specs with tsx, which is not installed. Install it: npm install --save-dev tsx\n",
    );
    process.exit(2);
  }
}

const { main } = await import("../dist/cli/main.js");
const { terminalAsk, terminalPrompt } = await import("../dist/cli/prompt.js");
// Ctrl+C (or a termination signal) ends a recording or a flow run cleanly (the browser is closed, the file is complete); a second one stops at once
const interrupt = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (interrupt.signal.aborted) process.exit(130);
    interrupt.abort();
  });
}
const code = await main(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  color: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
  env: process.env,
  signal: interrupt.signal,
  ...(terminalPrompt() && { prompt: terminalPrompt() }),
  ...(terminalAsk() && { ask: terminalAsk() }),
});
process.exit(code);
