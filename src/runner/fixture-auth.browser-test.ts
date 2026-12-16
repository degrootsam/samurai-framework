import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { testBrowser } from "../testing/test-browser.js";
import { checkFixture, runTests } from "./run.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

let server: Server;
let base: string;
let logins = 0;

before(async () => {
  // A site with a login form: the account page sends a browser without the session cookie to /login
  server = createServer((req, res) => {
    const html = (body: string) =>
      res.setHeader("content-type", "text/html").end(`<!doctype html>${body}`);
    if (req.method === "POST" && req.url === "/login") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        logins++;
        const form = new URLSearchParams(body);
        const ok =
          form.get("user") === "sam@example.test" && form.get("pass") === "pw";
        if (ok) res.setHeader("set-cookie", "sid=ok; Path=/; HttpOnly");
        res.writeHead(302, { location: ok ? "/account" : "/login" }).end();
      });
      return;
    }
    // The start page a logged-in browser gets, for a check on an element
    if (req.url === "/" && (req.headers.cookie ?? "").includes("sid=ok"))
      return html("<h1>Welcome</h1><button>Log out</button>");
    if (req.url === "/account")
      return (req.headers.cookie ?? "").includes("sid=ok")
        ? html("<h1>Welcome</h1>")
        : res.writeHead(302, { location: "/login" }).end();
    html(
      `<form method="post" action="/login"><input id="user" name="user"><input id="pass" name="pass" type="password"><button>Log in</button></form>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

/** A project whose `customer` auth fixture logs in with auth/login.spec.ts (outside the test folder) */
function project(password = "CUSTOMER_PW") {
  const dir = mkdtempSync(path.join(tmpdir(), "samurai-fixture-auth-"));
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(
    path.join(dir, "samurai.config.ts"),
    `export default {
  srcDir: "./specs", timeout: 30000, expect: { timeout: 3000 }, forbidOnly: false,
  browsers: [${JSON.stringify(testBrowser())}],
  environments: { staging: { baseURL: ${JSON.stringify(base)}, variables: { customerEmail: "sam@example.test" } } },
};`,
  );
  writeFileSync(
    path.join(dir, ".env.staging"),
    "SAMURAI_SECRET_CUSTOMER_PW=pw\nSAMURAI_SECRET_WRONG_PW=nope\n",
  );
  mkdirSync(path.join(dir, "fixtures"));
  writeFileSync(
    path.join(dir, "fixtures/customer.fixture.json"),
    JSON.stringify({
      kind: "auth",
      name: "customer",
      options: {
        method: "steps",
        test: { file: "../auth/login.spec.ts", title: "Log in" },
        check: { url: "/account" },
      },
      environments: {
        staging: {
          username: { variable: "customerEmail" },
          password: { secret: password },
        },
      },
    }),
  );
  mkdirSync(path.join(dir, "auth"));
  writeFileSync(
    path.join(dir, "auth/login.spec.ts"),
    `import { test } from ${API};
test("Log in", { inputs: { username: "", password: "" } }, async ({ page, inputs }) => {
  await page.goto("/login");
  await page.locator("#user").fill(inputs.username);
  await page.locator("#pass").fill(inputs.password);
  await page.locator("button").click();
});
`,
  );
  mkdirSync(path.join(dir, "specs"));
  writeFileSync(
    path.join(dir, "specs/account.spec.ts"),
    `import { test, expect } from ${API};
test("the account page opens logged in", async ({ page, customer }) => {
  await page.goto("/account");
  await expect(page.getByRole("heading")).toHaveText("Welcome");
  if (customer.username !== "sam@example.test") throw new Error("username " + customer.username);
});
`,
  );
  return dir;
}

const run = (dir: string, port: number) =>
  runTests({
    projectDir: dir,
    dataDir: path.join(dir, "data"),
    headless: true,
    port,
    workers: 1,
    reportPath: false,
    environment: "staging",
  });

const statuses = (summary: Awaited<ReturnType<typeof run>>) =>
  summary.tests.map((t) => [
    t.status,
    "message" in t ? (t as { message?: string }).message : undefined,
  ]);

test(
  "an auth fixture logs in with its login test, then reuses the saved session until it is too old",
  { timeout: 240000 },
  async () => {
    const dir = project();
    const session = path.join(dir, ".samurai/sessions/staging/customer.json");

    logins = 0;
    assert.deepEqual(statuses(await run(dir, 9841)), [["success", undefined]]);
    assert.equal(logins, 1);
    assert.equal(existsSync(session), true);
    assert.equal(
      readFileSync(path.join(dir, ".samurai/sessions/.gitignore"), "utf8"),
      "*\n",
    );
    // the password is never written: only the session cookie is
    assert.equal(readFileSync(session, "utf8").includes('pw"'), false);

    logins = 0;
    assert.deepEqual(statuses(await run(dir, 9842)), [["success", undefined]]);
    assert.equal(logins, 0, "the saved session was used");

    const old = new Date(Date.now() - 2 * 60 * 60_000);
    utimesSync(session, old, old);
    logins = 0;
    assert.deepEqual(statuses(await run(dir, 9843)), [["success", undefined]]);
    assert.equal(logins, 1, "a session older than 60 minutes logs in again");
  },
);

test(
  "a login that does not pass the check fails the test with the reason",
  { timeout: 180000 },
  async () => {
    const summary = await run(project("WRONG_PW"), 9844);
    assert.equal(summary.tests[0]?.status, "failed");
    assert.match(
      JSON.stringify(summary.tests[0]),
      /the login test \\"Log in\\" ran, but the check failed: \/account sent the browser to \/login/,
    );
  },
);

test(
  "an auth fixture without a login test fails the tests that use it, not the run",
  { timeout: 180000 },
  async () => {
    const dir = project();
    writeFileSync(
      path.join(dir, "fixtures/customer.fixture.json"),
      JSON.stringify({ kind: "auth", name: "customer", options: {} }),
    );
    const summary = await run(dir, 9845);
    assert.deepEqual(statuses(summary), [
      [
        "failed",
        'fixture "customer" setup failed: fixture "customer" has no login test: pick one in its options.test',
      ],
    ]);
  },
);

test(
  "checkFixture of an auth fixture logs what it did: the login, then the check",
  { timeout: 120000 },
  async () => {
    const dir = project();
    const result = await checkFixture({
      projectDir: dir,
      dataDir: path.join(dir, "data"),
      environment: "staging",
      name: "customer",
      port: 9865,
    });
    assert.equal(result.status, "passed", JSON.stringify(result));
    assert.deepEqual(result.outputs, { username: "sam@example.test" });
    assert.deepEqual(
      result.log.map((line) => line.text),
      ['logged in with "Log in"', "check passed: /account"],
    );
    assert.equal(result.setup.summary, "Logged in, check passed");
    assert.equal(result.teardown.summary, "Nothing to clean up");
  },
);

test(
  "an auth fixture's check takes locator code, as Pick login check writes it",
  { timeout: 120000 },
  async () => {
    const dir = project();
    const file = path.join(dir, "fixtures/customer.fixture.json");
    const fixture = JSON.parse(readFileSync(file, "utf8"));
    fixture.options.check = {
      locator: `getByRole("button", { name: "Log out" })`,
    };
    writeFileSync(file, JSON.stringify(fixture));
    const result = await checkFixture({
      projectDir: dir,
      dataDir: path.join(dir, "data"),
      environment: "staging",
      name: "customer",
      port: 9865,
    });
    assert.equal(result.status, "passed", JSON.stringify(result));
    assert.deepEqual(
      result.log.map((line) => line.text),
      [
        'logged in with "Log in"',
        `check passed: getByRole("button", { name: "Log out" })`,
      ],
    );
  },
);
