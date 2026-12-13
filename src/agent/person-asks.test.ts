import { test } from "node:test";
import assert from "node:assert/strict";
import { personAsks } from "./person-asks.js";
import { AgentController } from "./session.js";
import type { AgentEvent } from "./types.js";

const person = () => {
  const events: AgentEvent[] = [];
  const controller = new AgentController(
    { begin: async () => undefined, end: async () => "" },
    (event) => events.push(event),
  );
  return { events, controller, asks: personAsks(controller) };
};

test("a permissions question names them, carries what the agent asks for, and only allow lets it", async () => {
  for (const [answer, allowed] of [
    ["allow", true],
    ["don't allow", false],
    ["yes", false],
  ] as const) {
    const { events, controller, asks } = person();
    const question = {
      permissions: ["geolocation" as const, "camera" as const],
      location: { latitude: 52.37, longitude: 4.9 },
      reason: "The store finder asks where you are.",
    };
    const asked = asks.approvePermissions(question);
    const event = events.find((e) => e.type === "question");
    assert.deepEqual(event, {
      type: "question",
      id: "q1",
      question: "Give the test geolocation and camera and a fixed location?",
      options: ["allow", "don't allow"],
      permissions: question,
    });
    controller.answer("q1", answer);
    assert.equal(await asked, allowed);
  }
});
