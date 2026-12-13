import { test } from "node:test";
import assert from "node:assert/strict";
import { finish } from "./finish.js";
import type { ToolContext } from "./context.js";
import { SUMMARY_MARKDOWN, WRITING_RULES } from "../prompt.js";

test("the agent and the planner are told to keep the finish summary to 250 characters", () => {
  assert.match(WRITING_RULES, /finish summary is at most 250 characters/);
  assert.match(finish({} as ToolContext).description, /at most 250 characters/);
});

test("the agent and the planner are told to write the finish summary as Markdown", () => {
  assert.ok(WRITING_RULES.includes(SUMMARY_MARKDOWN));
  assert.match(SUMMARY_MARKDOWN, /Markdown, shown formatted/);
  assert.match(finish({} as ToolContext).description, /Markdown: \*\*bold\*\*/);
});
