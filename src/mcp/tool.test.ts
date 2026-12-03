import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import { defineMcpTool, forClient, fromToolResult } from "./tool.js";

const never = new AbortController().signal;

describe("MCP tool results", () => {
  it("puts the agent's words in the client's terms", () => {
    assert.equal(
      forClient(
        'Clicked e3 (button "Go"). Step written: await page.getByRole("button").click();',
      ),
      'Clicked e3 (button "Go"). Spec code: await page.getByRole("button").click();',
    );
    assert.equal(
      forClient("act(): e4 holds a secret; click it and use useSecret"),
      "act(): e4 holds a secret; click it and use use_secret",
    );
  });

  it("maps a failure to isError with the sentence, and an image to an image block", () => {
    assert.deepEqual(fromToolResult({ ok: false, error: "act(): no" }), {
      content: [{ type: "text", text: "act(): no" }],
      isError: true,
    });
    assert.deepEqual(
      fromToolResult({
        ok: true,
        message: "Screenshot attached.",
        image: { mediaType: "image/png", data: "AAA" },
      }),
      {
        content: [
          { type: "text", text: "Screenshot attached." },
          { type: "image", data: "AAA", mimeType: "image/png" },
        ],
      },
    );
  });

  it("answers wrong arguments and a throw in a sentence, never a schema dump", async () => {
    const tool = defineMcpTool({
      name: "try_it",
      description: "",
      inputSchema: z.object({ n: z.number() }),
      async execute({ n }) {
        if (n < 0) throw new Error("negative\nwith a long trace");
        return { content: [{ type: "text", text: String(n) }] };
      },
    });
    assert.deepEqual(await tool.call({ n: "x" }, never), {
      content: [
        {
          type: "text",
          text: "try_it(): invalid arguments (n: Invalid input: expected number, received string)",
        },
      ],
      isError: true,
    });
    assert.deepEqual(await tool.call({ n: -1 }, never), {
      content: [{ type: "text", text: "try_it(): negative with a long trace" }],
      isError: true,
    });
    assert.deepEqual(await tool.call({ n: 2 }, never), {
      content: [{ type: "text", text: "2" }],
    });
  });
});
