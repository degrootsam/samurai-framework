import { fileURLToPath } from "node:url";

/** The framework's compiled (or source) root: `dist/` or `src/`, one folder above this module */
const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The framework's own tests live beside its modules, and count as callers */
const TEST_FILE = /[.-](test|spec)\.[cm]?[jt]sx?:\d+/;

/** A stack frame of the framework's own modules or of Node itself, not of the caller */
function internal(frame: string): boolean {
  const at = frame.replace(/\\/g, "/").replace("file://", "");
  if (/\(node:|at node:/.test(at)) return true;
  return at.includes(ROOT.replace(/\\/g, "/")) && !TEST_FILE.test(at);
}

/**
 * Adds the frames of `site` (an `Error` made where the check was called) that lie outside the framework to the
 * stack of `err`, so the test's own line shows. A check rejects after awaits that V8's async stack cannot follow,
 * and its stack then names only framework code. The message is unchanged; frames already there are not repeated.
 * @param err What the check rejected with; anything but an `Error` is returned as it is
 * @param site An `Error` created synchronously when the check was called
 */
export function withCallSite(err: unknown, site: Error): unknown {
  if (!(err instanceof Error) || typeof err.stack !== "string") return err;
  const stack = err.stack;
  const frames = (site.stack ?? "")
    .split("\n")
    .slice(1)
    .filter((frame) => !internal(frame) && !stack.includes(frame.trim()));
  if (frames.length > 0) err.stack = `${stack}\n${frames.join("\n")}`;
  return err;
}
