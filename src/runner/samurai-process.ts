import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** What a `samurai` command run in a child process printed, and how it ended */
interface CommandOutput {
  /** The exit code; null when the process was killed */
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs one `samurai` command (`list`, `run`) in the project folder and collects what it prints */
export type RunSamurai = (
  args: string[],
  options: {
    cwd: string;
    signal: AbortSignal;
    /** On top of this process's environment */
    env?: Record<string, string>;
    /** Called with each line of stdout as it comes */
    onLine?: (line: string) => void;
  },
) => Promise<CommandOutput>;

/** This package's own binary: it hands the command to the project's copy of the framework when it has one */
const BIN = fileURLToPath(new URL("../../bin/samurai.mjs", import.meta.url));

/**
 * The command in a child process, never in this one: stdout here is the MCP protocol, which a spec's
 * `console.log` must not reach, and a fresh process imports the specs and their helpers as they are now
 */
export const runSamurai: RunSamurai = (args, { cwd, signal, env, onLine }) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      cwd,
      env: {
        ...process.env,
        NO_COLOR: "1",
        SAMURAI_FAILURE_EVIDENCE: "1",
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
      signal,
      killSignal: "SIGTERM",
    });
    let stdout = "";
    let stderr = "";
    let told = 0;
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk;
      if (!onLine) return;
      for (let end; (end = stdout.indexOf("\n", told)) >= 0; told = end + 1)
        onLine(stdout.slice(told, end));
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) =>
      signal.aborted ? resolve({ code: null, stdout, stderr }) : reject(error),
    );
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
