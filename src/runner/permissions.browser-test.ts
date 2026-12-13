import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { LONG, passed, project, run } from "../testing/use-setup.js";

/** Two origins of one server: the page asks for its geolocation permission as soon as it loads */
let server: Server;
before(async () => {
  server = createServer((_req, res) =>
    res.setHeader("content-type", "text/html").end(
      `<!doctype html><script>
        window.asked = navigator.permissions.query({ name: "geolocation" }).then((s) => s.state);
      </script>`,
    ),
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  process.env.PERMISSION_A = `http://127.0.0.1:${port}`;
  process.env.PERMISSION_B = `http://localhost:${port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));

/** What a page reads on load and from getCurrentPosition, on both origins */
const READ = `
const read = (page) => page.evaluate(\`async () => ({
  onLoad: await window.asked,
  position: await new Promise((resolve) => navigator.geolocation.getCurrentPosition(
    (p) => resolve([p.coords.latitude, p.coords.longitude]),
    (e) => resolve("error " + e.code),
    { timeout: 2000 })),
})\`);
const both = async (page) => {
  await page.navigateTo(process.env.PERMISSION_A + "/");
  const a = await read(page);
  await page.navigateTo(process.env.PERMISSION_B + "/");
  return { a, b: await read(page) };
};
`;

test(
  "use.permissions grants geolocation on every origin before the page asks, and use.geolocation answers; a test without it keeps the browser's default",
  LONG,
  async () => {
    const { dir, json } = project(
      `${READ}
const states = (page) => page.evaluate(\`async () => ({
  geolocation: await window.asked,
  notifications: (await navigator.permissions.query({ name: "notifications" })).state,
})\`);
test("before", async ({ page }) => {
  await page.navigateTo(process.env.PERMISSION_A + "/");
  logJSON({ name: "before", states: await states(page) });
});
test("own options", { use: { permissions: ["geolocation"], geolocation: { latitude: 52.37, longitude: 4.9 } } }, async ({ page }) => {
  logJSON({ name: "own", ...(await both(page)) });
});
test.describe("file layer", () => {
  test.use({ permissions: ["geolocation", "notifications", "clipboard-read"], geolocation: { latitude: 48.85, longitude: 2.35 } });
  test("through test.use", async ({ page }) => {
    logJSON({ name: "use", ...(await both(page)) });
  });
});
test("after", async ({ page }) => {
  await page.navigateTo(process.env.PERMISSION_A + "/");
  logJSON({ name: "after", states: await states(page) });
});
`,
      { baseURL: process.env.PERMISSION_A },
    );
    passed(await run(dir, 9701));
    const byName = Object.fromEntries(json().map((line) => [line.name, line]));
    const granted = (latitude: number, longitude: number) => ({
      onLoad: "granted",
      position: [latitude, longitude],
    });
    assert.deepEqual(byName.own?.a, granted(52.37, 4.9));
    assert.deepEqual(byName.own?.b, granted(52.37, 4.9));
    assert.deepEqual(byName.use?.a, granted(48.85, 2.35));
    assert.deepEqual(byName.use?.b, granted(48.85, 2.35));
    // A test without the option finds the browser's own default, not what an earlier test was granted
    assert.deepEqual(byName.after?.states, byName.before?.states);
  },
);

test(
  "without use.permissions a page finds geolocation at prompt in every browser, and no real position",
  LONG,
  async () => {
    const { dir, json } = project(
      `
test("nothing ticked", async ({ page }) => {
  await page.navigateTo(process.env.PERMISSION_A + "/");
  logJSON(await page.evaluate(\`async () => ({
    state: await window.asked,
    // getCurrentPosition's own timeout only starts once the permission is given
    position: await Promise.race([
      new Promise((resolve) => navigator.geolocation.getCurrentPosition(
        () => resolve("a position"),
        (e) => resolve("error " + e.code))),
      new Promise((resolve) => setTimeout(() => resolve("no answer"), 2000)),
    ]),
  })\`));
});
`,
      { baseURL: process.env.PERMISSION_A },
    );
    passed(await run(dir, 9703));
    const [seen] = json();
    assert.equal(seen?.state, "prompt");
    // Chrome turns the prompt nobody answers down at once, Firefox leaves it open until the timeout
    assert.notEqual(seen?.position, "a position");
  },
);
