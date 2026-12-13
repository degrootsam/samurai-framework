import type { AgentController } from "./session.js";
import type {
  CodeSuggestion,
  PermissionsQuestion,
  StepEditQuestion,
} from "./types.js";

/** "geolocation and camera" */
const names = (list: readonly string[]) =>
  list.length < 2
    ? list.join("")
    : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;

/**
 * The questions a run puts to the person before it does something they decide on, each a `question` event with what
 * it is about; the person's answer is the word of the first option, or anything else for no
 */
export function personAsks(controller: AgentController) {
  return {
    /** Whether the written test may be run */
    mayRun: async (question: string) =>
      (await controller.ask(question, ["run", "not now"], { verify: true }))
        .trim()
        .toLowerCase() === "run",
    /** Whether the code the agent suggests may run */
    approve: async (code: CodeSuggestion) =>
      (await controller.ask(
        `Run the agent's code for step ${code.step}?`,
        ["run", "don't run"],
        { code },
      )) === "run",
    /** Whether a step of the person's may be taken out (`after` absent) or changed */
    approveEdit: async (edit: StepEditQuestion) =>
      edit.after === undefined
        ? (await controller.ask(
            `Remove step ${edit.step}?`,
            ["remove", "keep"],
            {
              remove: edit,
            },
          )) === "remove"
        : (await controller.ask(
            `Change step ${edit.step}?`,
            ["change", "keep"],
            {
              change: edit,
            },
          )) === "change",
    /** Whether the test may get these permissions and this location */
    approvePermissions: async (permissions: PermissionsQuestion) =>
      (await controller.ask(
        `Give the test ${names(permissions.permissions)}${permissions.location ? " and a fixed location" : ""}?`,
        ["allow", "don't allow"],
        { permissions },
      )) === "allow",
  };
}
