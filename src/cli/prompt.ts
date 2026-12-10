import { createInterface } from "node:readline";
import { Cancelled, type Ask } from "./ask.js";
import type { Io } from "./io.js";

const isOn = (value: string | undefined) =>
  value !== undefined && !["", "0", "false"].includes(value.toLowerCase());

/** Asks on the terminal, one line at a time; undefined when stdin is none (a pipe, CI), so a command knows it cannot ask */
export function terminalPrompt(
  env: Io["env"] = process.env,
): ((question: string) => Promise<string>) | undefined {
  if (!process.stdin.isTTY || isOn(env.SAMURAI_NO_INPUT)) return undefined;
  return (question) =>
    new Promise((resolve) => {
      const lines = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      lines.question(question, (answer) => {
        lines.close();
        resolve(answer);
      });
    });
}

/**
 * Asks for what a command line left out, with lists to pick from; undefined when there is no person to ask: input or
 * output is not a terminal, `CI` is set, or `SAMURAI_NO_INPUT` is
 */
export function terminalAsk(
  env: Io["env"] = process.env,
  terminal: {
    stdin: { isTTY?: boolean };
    stdout: { isTTY?: boolean };
  } = process,
): Ask | undefined {
  if (!terminal.stdin.isTTY || !terminal.stdout.isTTY) return undefined;
  if (isOn(env.CI?.trim()) || isOn(env.SAMURAI_NO_INPUT)) return undefined;
  // Loaded when a question is asked: most command lines never ask one
  const prompts = async <T>(
    ask: (p: typeof import("@clack/prompts")) => Promise<unknown>,
  ): Promise<T> => {
    const p = await import("@clack/prompts");
    const answer = await ask(p);
    if (p.isCancel(answer)) throw new Cancelled("Cancelled");
    return answer as T;
  };
  return {
    text: (message, example, enter) =>
      prompts<string>((p) =>
        p.text({
          message,
          ...(example !== undefined && { placeholder: example }),
          ...(enter === "accepts" && example !== undefined
            ? { defaultValue: example }
            : {
                validate: (value: string | undefined) =>
                  value?.trim() ? undefined : "Type an answer, or press Ctrl+C",
              }),
        }),
      ).then((answer) => answer.trim()),
    select: (message, options) =>
      prompts<string>((p) => p.select({ message, options })),
    confirm: (message) => prompts<boolean>((p) => p.confirm({ message })),
  };
}
