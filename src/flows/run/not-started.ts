import type { FlowFile } from "../core/index.js";
import type { ResolvedGroup } from "../../runner/groups.js";

/**
 * The Test and Group nodes that must not start, by node id, with their message: a Test node whose `ref.testId` is a
 * key of `byTest`, and a Group node whose group has such a test (the message of its first one, in the group's order).
 * A test id no node runs is ignored.
 */
export function notStartedNodes(
  flow: FlowFile,
  groups: Pick<ResolvedGroup, "name" | "testIds">[],
  byTest: Record<string, string> | undefined,
): Record<string, string> {
  const nodes: Record<string, string> = {};
  if (!byTest) return nodes;
  const messageOf = (id: string) =>
    Object.prototype.hasOwnProperty.call(byTest, id) ? byTest[id] : undefined;
  for (const node of flow.nodes) {
    const ids =
      node.kind === "test"
        ? [node.ref?.testId ?? ""]
        : node.kind === "group"
          ? (groups.find((g) => g.name === node.ref?.group)?.testIds ?? [])
          : [];
    const id = ids.find((t) => messageOf(t) !== undefined);
    if (id !== undefined) nodes[node.id] = messageOf(id)!;
  }
  return nodes;
}
