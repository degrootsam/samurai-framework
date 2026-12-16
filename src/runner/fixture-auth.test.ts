import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { authOptions, resolveRef } from "./fixture-auth-options.js";
import type { FixtureFile } from "./fixture-files.js";
import { readSession, sessionFile, writeSession } from "./fixture-sessions.js";

const file = (options: Record<string, unknown> = {}): FixtureFile => ({
  kind: "auth" as FixtureFile["kind"],
  name: "customer",
  options,
  environments: {},
  off: [],
  file: "/p/fixtures/customer.fixture.json",
});

const login = { test: { file: "auth/login.spec.ts", title: "Log in" } };

describe("authOptions", () => {
  it("takes a fixture without a login test yet: it fails at setup, not the whole run", () => {
    assert.deepEqual(authOptions(file(), {}), {
      method: "steps",
      reuseSession: true,
      maxAgeMinutes: 60,
    });
  });

  it("fills in the defaults: steps, reuse the session, 60 minutes", () => {
    assert.deepEqual(authOptions(file(), login), {
      method: "steps",
      test: login.test,
      reuseSession: true,
      maxAgeMinutes: 60,
    });
  });

  it("keeps the check and the references to a variable and a secret", () => {
    const options = {
      ...login,
      check: { url: "/account" },
      username: { variable: "customerEmail" },
      password: { secret: "CUSTOMER_PW" },
      reuseSession: false,
      maxAgeMinutes: 15,
    };
    assert.deepEqual(authOptions(file(), options), {
      method: "steps",
      ...options,
    });
  });

  it("refuses what it cannot run, naming the file", () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ ...login, method: "api" }, /"api" is not supported yet/],
      [{ ...login, method: "magic" }, /method must be "steps"/],
      [{ test: { file: "a.spec.ts" } }, /options.test must name/],
      [{ ...login, check: { url: "/a", locator: "#b" } }, /check must be/],
      [{ ...login, password: "hunter2" }, /password must be \{ "variable"/],
      [{ ...login, username: { secret: "" } }, /username must be/],
      [{ ...login, reuseSession: "yes" }, /reuseSession must be/],
      [{ ...login, maxAgeMinutes: 0 }, /maxAgeMinutes must be/],
      [{ ...login, cookies: [] }, /unknown key "cookies"/],
    ];
    for (const [options, message] of cases)
      assert.throws(
        () => authOptions(file(), options),
        (error: Error) =>
          error.message.startsWith("customer.fixture.json: ") &&
          message.test(error.message),
      );
  });
});

describe("resolveRef", () => {
  it("reads the environment's variable or the secret", () => {
    const env = { customerEmail: "sam@example.test" };
    const secrets = { CUSTOMER_PW: "s3cret" };
    assert.equal(
      resolveRef({ variable: "customerEmail" }, env, secrets),
      "sam@example.test",
    );
    assert.equal(resolveRef({ secret: "CUSTOMER_PW" }, env, secrets), "s3cret");
  });
});

describe("sessions", () => {
  const project = () => mkdtempSync(path.join(tmpdir(), "samurai-sessions-"));
  const state = {
    cookies: [{ name: "sid", value: "1", domain: "h", expires: -1 }],
    origins: [],
  };

  it("lives in .samurai/sessions/<environment>/<name>.json", () => {
    assert.equal(
      sessionFile("/p", "staging", "customer"),
      path.join("/p", ".samurai", "sessions", "staging", "customer.json"),
    );
  });

  it("is saved for the owner only, and its folder ignores itself in git", () => {
    const dir = project();
    const target = sessionFile(dir, "staging", "customer");
    writeSession(dir, target, state);
    assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), state);
    assert.equal(statSync(target).mode & 0o777, 0o600);
    assert.equal(
      readFileSync(
        path.join(dir, ".samurai", "sessions", ".gitignore"),
        "utf8",
      ),
      "*\n",
    );
  });

  it("is read back while it is younger than the maximum age", () => {
    const dir = project();
    const target = sessionFile(dir, "staging", "customer");
    writeSession(dir, target, state);
    assert.deepEqual(readSession(target, 60), state);
    const old = new Date(Date.now() - 61 * 60_000);
    utimesSync(target, old, old);
    assert.equal(readSession(target, 60), undefined);
    assert.deepEqual(readSession(target, 120), state);
  });

  it("is none when it was never saved", () => {
    const target = sessionFile(project(), "staging", "nobody");
    assert.equal(existsSync(target), false);
    assert.equal(readSession(target, 60), undefined);
  });
});
