import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CANDIDATES,
  LOCATOR,
  TARGET,
  lastOf,
  msg,
  setup,
} from "./controller-fixture.js";
import type { LoginCheck } from "./types.js";

const LOGIN = { fixtureLabel: "Logged-in customer" };
const loginPick = (id: number) =>
  msg({ action: "login-pick", id, target: TARGET, candidates: CANDIDATES });
const use = (id: number) => msg({ action: "login-check", id });

/** A controller recording the login of an auth fixture, and the checks it reported */
function login(overrides = {}) {
  const checks: LoginCheck[] = [];
  const env = setup(
    { loginCheck: LOGIN },
    { loginCheck: (check) => checks.push(check), ...overrides },
  );
  return { ...env, checks };
}

describe("ToolbarController login check", () => {
  it("draws no hint bar without loginCheck", async () => {
    const { controller, last } = setup();
    await controller.handle(msg({ action: "ready" }));
    assert.equal(last().loginCheck, undefined);
  });

  it("names the fixture in the state while nothing is picked", async () => {
    const { controller, last } = login();
    await controller.handle(msg({ action: "ready" }));
    assert.deepEqual(last().loginCheck, { fixtureLabel: "Logged-in customer" });
  });

  it("answers a pick with the element's label and its locator as code", async () => {
    const { controller, replies, observed, checks } = login();
    await controller.handle(loginPick(7));
    assert.deepEqual(replies, [
      {
        id: 7,
        result: {
          ok: true,
          label: `textbox "Email"`,
          locator: `getByRole("textbox", { name: "Email" })`,
        },
      },
    ]);
    // Only the question: nothing is recorded or reported yet
    assert.deepEqual(observed, []);
    assert.deepEqual(checks, []);
  });

  it("Use as login check records a Visible expect step, reports the check and shows it picked", async () => {
    const { controller, replies, observed, checks, last } = login();
    await controller.handle(loginPick(7));
    assert.ok(controller.accept(use(7)));
    await controller.handle(use(7));
    assert.deepEqual(observed, [
      {
        type: "expect",
        locator: LOCATOR,
        not: false,
        expectation: { matcher: "toBeVisible" },
      },
    ]);
    assert.deepEqual(checks, [
      {
        locator: `getByRole("textbox", { name: "Email" })`,
        label: `textbox "Email"`,
      },
    ]);
    assert.deepEqual(lastOf(replies), { id: 7, result: { ok: true } });
    assert.deepEqual(last().loginCheck, {
      fixtureLabel: "Logged-in customer",
      picked: `textbox "Email"`,
    });
    // A double click's second copy is dropped
    assert.equal(controller.accept(use(7)), false);
  });

  it("keeps the locator's fallbacks in the step, and its frames in the check's code", async () => {
    const framed = {
      chain: [CANDIDATES[0]!],
      fallbacks: [[{ method: "getByCss" as const, css: "#email" }]],
      frames: ["#login"],
    };
    const { controller, observed, checks } = login({
      rank: async () => framed,
    });
    await controller.handle(loginPick(3));
    await controller.handle(use(3));
    assert.deepEqual(observed[0], {
      type: "expect",
      locator: framed,
      not: false,
      expectation: { matcher: "toBeVisible" },
    });
    assert.equal(
      checks[0]!.locator,
      `frameLocator("#login").getByRole("textbox", { name: "Email" })`,
    );
  });

  it("refuses Use for an element that wasn't picked, or after the page changed", async () => {
    const { controller, replies, observed, checks } = login();
    await controller.handle(use(9));
    assert.deepEqual(lastOf(replies), {
      id: 9,
      result: { ok: false, error: "Pick the element again" },
    });
    await controller.handle(loginPick(10));
    controller.loaded();
    await controller.handle(use(10));
    assert.deepEqual(lastOf(replies), {
      id: 10,
      result: { ok: false, error: "Pick the element again" },
    });
    assert.deepEqual(observed, []);
    assert.deepEqual(checks, []);
  });

  it("refuses an element no locator identifies", async () => {
    const { controller, replies } = login({ rank: async () => undefined });
    await controller.handle(loginPick(4));
    assert.deepEqual(replies, [
      {
        id: 4,
        result: {
          ok: false,
          error: "This element can’t be identified uniquely",
        },
      },
    ]);
  });

  it("records nothing while paused", async () => {
    const { controller, replies, observed } = login();
    await controller.handle(loginPick(5));
    await controller.handle(msg({ action: "pause" }));
    await controller.handle(use(5));
    await controller.handle(loginPick(6));
    assert.deepEqual(
      replies.slice(1).map((r) => r.result),
      [
        { ok: false, error: "Nothing you do now is recorded." },
        { ok: false, error: "Nothing you do now is recorded." },
      ],
    );
    assert.deepEqual(observed, []);
  });

  it("Change and a second Use report the new check and record its step too", async () => {
    const { controller, checks, observed, last } = login();
    await controller.handle(loginPick(1));
    await controller.handle(use(1));
    await controller.handle(loginPick(2));
    await controller.handle(use(2));
    assert.equal(checks.length, 2);
    assert.equal(observed.length, 2);
    assert.equal(last().loginCheck?.picked, `textbox "Email"`);
  });
});
