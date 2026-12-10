import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Ask } from "../cli/ask.js";

/** A project folder with `files` (and a package.json), and `work` run inside it */
export async function inProjectFolder<T>(
  files: Record<string, string>,
  work: (dir: string) => Promise<T>,
): Promise<T> {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-cli-"));
  for (const [file, text] of Object.entries({
    "package.json": '{"type":"module"}',
    ...files,
  })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  const previous = process.cwd();
  process.chdir(dir);
  try {
    return await work(dir);
  } finally {
    process.chdir(previous);
  }
}

/** A person at a terminal who gives `answers` in order; `asked` collects the questions. One answer too few throws */
export function person(...answers: (string | boolean)[]) {
  const asked: string[] = [];
  const answer = (question: string) => {
    asked.push(question);
    const next = answers.shift();
    if (next === undefined)
      throw new Error(`nobody answers "${question}" in this test`);
    return Promise.resolve(next);
  };
  const ask: Ask = {
    text: async (question) => (await answer(question)) as string,
    select: async (question, options) => {
      const value = (await answer(question)) as string;
      if (!options.some((option) => option.value === value))
        throw new Error(`"${value}" is not a choice of "${question}"`);
      return value;
    },
    confirm: async (question) => (await answer(question)) as boolean,
  };
  return { ask, asked };
}
