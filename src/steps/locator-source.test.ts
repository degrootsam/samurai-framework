import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { locatorFromSource } from "./locator-source.js";

describe("locatorFromSource", () => {
  it("reads locator code, with or without page. in front", () => {
    const spec = {
      chain: [{ method: "getByRole", role: "button", name: "Log out" }],
      fallbacks: [],
    };
    assert.deepEqual(
      locatorFromSource(`getByRole("button", { name: "Log out" })`),
      spec,
    );
    assert.deepEqual(
      locatorFromSource(`page.getByRole('button', { name: 'Log out' })`),
      spec,
    );
    assert.deepEqual(locatorFromSource(` getByTestId("logout") `), {
      chain: [{ method: "getByTestId", testId: "logout" }],
      fallbacks: [],
    });
  });

  it("reads iframes in front of the locator", () => {
    assert.deepEqual(
      locatorFromSource(`frameLocator("#login").getByText("Welcome")`),
      {
        chain: [{ method: "getByText", text: "Welcome" }],
        fallbacks: [],
        frames: ["#login"],
      },
    );
  });

  it("leaves selectors and anything else alone", () => {
    for (const text of [
      "#logout",
      "[data-testid=logout]",
      "button.logout",
      "//button[text()='Log out']",
      "div:has(> a)",
      "count(//a)",
      `getByRole("button"); alert(1)`,
      "",
    ])
      assert.equal(locatorFromSource(text), undefined, text);
  });
});
