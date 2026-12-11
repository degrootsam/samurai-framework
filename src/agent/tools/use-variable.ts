import { z } from "zod";
import { writtenText } from "../recording.js";
import { defineTool } from "./context.js";

/** Types an environment variable, so that the test reads it too: `env.NAME` */
export const useVariable = defineTool({
  name: "useVariable",
  description:
    "Type an environment variable (a user name, an address of the environment) into the field that has focus, so the " +
    "test reads it as env.NAME. Click the field first. Only the listed variables exist.",
  inputSchema: z.object({
    name: z
      .string()
      .min(1)
      .describe("The variable's name, for example TEST_EMAIL"),
  }),
  async execute({ name }, context) {
    const variables = context.variables ?? {};
    if (!Object.keys(variables).includes(name))
      return {
        ok: false,
        error: `useVariable(): there is no variable ${name}; there are: ${Object.keys(variables).join(", ")}`,
      };
    const located = await context.snapshots.locateFocused();
    await located.locator.fill(String(variables[name]), {
      timeout: context.actionTimeout,
    });
    // Written as `env.NAME`, not the value
    const events = context.steps.observe({
      type: "insert",
      locator: located.spec,
      value: { kind: "env", name },
    });
    context.live?.acted({
      locator: located.locator,
      label: `filled ${/"(.*)"$/.exec(located.description)?.[0] ?? located.description} with ${name}`,
      ...(events.length > 0 &&
        context.steps.count !== undefined && { step: context.steps.count }),
      before: null,
    });
    return {
      ok: true,
      message: `Filled ${located.description} with the variable ${name}.${writtenText(events)}`,
    };
  },
});
