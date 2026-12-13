import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, it } from "node:test";
import { failing, setup, stops } from "../testing/browser-context-fixture.js";

afterEach(() => stops.splice(0).forEach((stop) => stop()));

const granted = (name: string, origin: string, userContext?: string) => ({
  descriptor: { name },
  state: "granted",
  origin,
  ...(userContext && { userContext }),
});

const navigation = (userContext: string, url: string) => ({
  context: "tab-9",
  navigation: "n1",
  timestamp: 0,
  url,
  userContext,
});

describe("use.permissions", () => {
  it("grants to the base URL's origin in every context, the default one without a user context", async () => {
    const { browser, commands } = setup();
    const other = await browser.newContext();
    await browser.grantPermissions(
      ["geolocation", "notifications"],
      "https://shop.test/app/",
    );
    assert.deepEqual(commands("permissions.setPermission"), [
      granted("geolocation", "https://shop.test"),
      granted("notifications", "https://shop.test"),
      granted("geolocation", "https://shop.test", other.id),
      granted("notifications", "https://shop.test", other.id),
    ]);
    assert.deepEqual(commands("session.subscribe"), [
      { events: ["browsingContext.navigationStarted"] },
    ]);
  });

  it("grants to each new web origin a page starts to navigate to, once, in that page's context", async () => {
    const { ws, browser, commands } = setup();
    await browser.grantPermissions(["geolocation"]);
    ws.emitEvent(
      "browsingContext.navigationStarted",
      navigation("u7", "https://maps.test/here?x=1"),
    );
    ws.emitEvent(
      "browsingContext.navigationStarted",
      navigation("u7", "https://maps.test/there"),
    );
    ws.emitEvent(
      "browsingContext.navigationStarted",
      navigation("default", "http://127.0.0.1:8080/"),
    );
    ws.emitEvent(
      "browsingContext.navigationStarted",
      navigation("default", "about:blank"),
    );
    await sleep(30);
    assert.deepEqual(commands("permissions.setPermission"), [
      granted("geolocation", "https://maps.test", "u7"),
      granted("geolocation", "http://127.0.0.1:8080"),
    ]);
  });

  it("a context made later gets the base URL's origin", async () => {
    const { browser, commands } = setup();
    await browser.grantPermissions(["camera"], "https://shop.test");
    const later = await browser.newContext();
    assert.deepEqual(commands("permissions.setPermission"), [
      granted("camera", "https://shop.test"),
      granted("camera", "https://shop.test", later.id),
    ]);
  });

  it("names added later are granted where the earlier ones were", async () => {
    const { browser, commands } = setup();
    await browser.grantPermissions(["geolocation"], "https://shop.test");
    await browser.grantPermissions(["geolocation", "camera"]);
    assert.deepEqual(commands("permissions.setPermission"), [
      granted("geolocation", "https://shop.test"),
      granted("camera", "https://shop.test"),
    ]);
  });

  it("a permission the browser does not know is skipped from then on", async () => {
    const { ws, browser, commands } = setup({
      "permissions.setPermission": (params) =>
        params.descriptor.name === "clipboard-read"
          ? failing(
              "invalid argument",
              "'clipboard-read' (value of 'name' member of PermissionDescriptor) is not a valid value for enumeration PermissionName.",
            )
          : {},
    });
    await browser.grantPermissions(
      ["clipboard-read", "geolocation"],
      "https://shop.test",
    );
    ws.emitEvent(
      "browsingContext.navigationStarted",
      navigation("default", "https://maps.test/"),
    );
    await sleep(30);
    assert.deepEqual(
      commands("permissions.setPermission").map(
        (p) => `${p.descriptor.name} ${p.origin}`,
      ),
      [
        "clipboard-read https://shop.test",
        "geolocation https://shop.test",
        "geolocation https://maps.test",
      ],
    );
  });

  it("close() puts the grants of the browser's own context back to prompt; a user context goes with its grants", async () => {
    const { ws, browser, commands } = setup({
      "permissions.setPermission": () => ({}),
      "browser.close": () => ({}),
    });
    await browser.grantPermissions(["geolocation"], "https://shop.test");
    ws.emitEvent(
      "browsingContext.navigationStarted",
      navigation("u7", "https://maps.test/"),
    );
    await sleep(30);
    await browser.close();
    assert.deepEqual(
      commands("permissions.setPermission").filter((p) => p.state === "prompt"),
      [
        {
          descriptor: { name: "geolocation" },
          state: "prompt",
          origin: "https://shop.test",
        },
      ],
    );
  });

  it("another failure is not taken for a missing permission", async () => {
    const { browser } = setup({
      "permissions.setPermission": () => failing("unknown error", "broken"),
    });
    await assert.rejects(
      browser.grantPermissions(["geolocation"], "https://shop.test"),
      /broken/,
    );
  });
});
