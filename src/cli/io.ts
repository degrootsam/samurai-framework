import type { Ask } from "./ask.js";

/** What the command line reads from and writes to; the process supplies it, tests fake it */
export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  /** Whether output goes to a terminal that shows colours */
  color: boolean;
  env: Partial<NodeJS.ProcessEnv>;
  /** Aborts a recording (Ctrl+C) */
  signal?: AbortSignal;
  /** Asks the person at the terminal; set when stdin is a terminal, so a command may ask questions */
  prompt?: (question: string) => Promise<string>;
  /** Asks for what the command line left out; set when there is a person at a terminal (not in CI, see `terminalAsk`) */
  ask?: Ask;
}
