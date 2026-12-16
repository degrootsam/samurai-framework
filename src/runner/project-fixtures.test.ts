import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { SamuraiTestConfig } from "../types/config.js";
import type { RegisteredTestCase } from "../types/test.js";
import { layersOf } from "./fixture-registry.js";
import { checkTestFixtureUse, effectiveFixtureUse } from "./fixture-use.js";
import { withProject } from "./project.js";
import {
  fixtureLayersOf,
  projectFixtureCatalog,
  readProjectFixtures,
} from "./project-fixtures.js";
import { test as samurai } from "./registry.js";
import { newSuite } from "./suite.js";

const make = async ({}: any, use: (value: unknown) => Promise<void>) => use(1);
const shop = samurai.extend<any>({ order: make, customer: make });

/** A project folder whose fixtures folder holds `files` (name to file content) */
function projectWith(files: Record<string, object>, folder = "fixtures") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "project-fixtures-"));
  mkdirSync(path.join(dir, folder));
  for (const [name, content] of Object.entries(files))
    writeFileSync(
      path.join(dir, folder, `${name}.fixture.json`),
      JSON.stringify({ kind: "network", name, ...content }),
    );
  return dir;
}

describe("readProjectFixtures", () => {
  it("puts the fixture files next to the code fixtures", () => {
    const dir = projectWith({ paymentsDown: { label: "Payments down" } });
    const { layers, files } = readProjectFixtures({ fixtures: [shop] }, dir);
    assert.deepEqual([...layers.keys()], ["order", "customer", "paymentsDown"]);
    assert.deepEqual([...files.keys()], ["paymentsDown"]);
  });

  it("reads the folder the config names", () => {
    const dir = projectWith({ mocks: {} }, "setup");
    assert.equal(readProjectFixtures({}, dir).layers.size, 0);
    assert.deepEqual(
      [...readProjectFixtures({ fixturesDir: "setup" }, dir).layers.keys()],
      ["mocks"],
    );
  });

  it("refuses a name a fixture file and config.fixtures both define", () => {
    const dir = projectWith({ order: {} });
    assert.throws(
      () => readProjectFixtures({ fixtures: [shop] }, dir),
      /fixture "order" is defined twice: in config\.fixtures and in order\.fixture\.json/,
    );
  });
});

describe("projectFixtureCatalog", () => {
  it("lists the app-made fixtures after the code ones, with their kind, file and where they are off", () => {
    const dir = projectWith({
      paymentsDown: {
        label: "Payments down",
        icon: "wifi-off",
        off: ["production"],
      },
    });
    const catalog = projectFixtureCatalog({ fixtures: [shop] }, dir);
    assert.deepEqual(
      catalog.map((entry) => [entry.name, entry.made?.kind]),
      [
        ["order", undefined],
        ["customer", undefined],
        ["paymentsDown", "network"],
      ],
    );
    assert.deepEqual(catalog[2], {
      name: "paymentsDown",
      label: "Payments down",
      icon: "wifi-off",
      scope: "test",
      auto: false,
      overridesBuiltIn: false,
      dependencies: ["page"],
      made: { kind: "network", file: "fixtures/paymentsDown.fixture.json" },
      off: ["production"],
    });
  });

  it("lists an auth fixture with what it reads and its username output, unless that is a secret", () => {
    const login = { test: { file: "auth/login.spec.ts", title: "Log in" } };
    const dir = projectWith({
      customer: {
        kind: "auth",
        options: { ...login, username: { variable: "customerEmail" } },
      },
      admin: {
        kind: "auth",
        options: login,
        environments: { staging: { username: { secret: "ADMIN_USER" } } },
      },
    });
    const byName = new Map(
      projectFixtureCatalog({}, dir).map((entry) => [entry.name, entry]),
    );
    const customer = byName.get("customer")!;
    assert.deepEqual(customer.made, {
      kind: "auth",
      file: "fixtures/customer.fixture.json",
    });
    assert.deepEqual(customer.outputs, [{ name: "username" }]);
    assert.ok(customer.dependencies.includes("secrets"));
    assert.equal(byName.get("admin")!.outputs, undefined);
  });
});

const plainTest = (...use: object[]) =>
  ({
    name: "t",
    file: "/p/a.spec.ts",
    titlePath: ["t"],
    function: async () => {},
    suite: { ...newSuite(), use },
  }) as unknown as RegisteredTestCase;

describe("in a run", () => {
  const config: SamuraiTestConfig = {
    fixtures: [shop],
    environments: { staging: {}, production: {} },
    use: { fixtures: { paymentsDown: true } },
  };

  it("a test made with the plain test gets the project's fixtures; its own extend wins a shared name", async () => {
    const dir = projectWith({ paymentsDown: {} });
    await withProject(
      { projectDir: dir, config, environment: "staging" },
      async () => {
        assert.deepEqual(
          [...(fixtureLayersOf({}) ?? new Map()).keys()],
          ["order", "customer", "paymentsDown"],
        );
        const own = samurai.extend<any>({ order: make });
        const layers = fixtureLayersOf({ extension: layersOf(own) })!;
        assert.equal(layers.get("order"), layersOf(own)!.get("order"));
        checkTestFixtureUse({ fixtures: { paymentsDown: true } }, undefined);
        const use = await effectiveFixtureUse(plainTest());
        assert.deepEqual(use.attach, ["paymentsDown"]);
        assert.equal(use.disabled.size, 0);
      },
    );
    assert.equal(fixtureLayersOf({}), undefined);
  });

  it("a fixture file's off list turns it off in those environments", async () => {
    const dir = projectWith({ paymentsDown: { off: ["production"] } });
    await withProject(
      { projectDir: dir, config, environment: "production" },
      async () => {
        const use = await effectiveFixtureUse(plainTest());
        assert.equal(
          use.disabled.get("paymentsDown"),
          "Fixture paymentsDown is turned off in production",
        );
      },
    );
  });

  it("a broken fixture file refuses the run before any test", async () => {
    const dir = projectWith({ paymentsDown: { kind: "api-seed" } });
    await assert.rejects(
      withProject({ projectDir: dir, config }, async () => undefined),
      /paymentsDown\.fixture\.json: kind "api-seed" is not supported/,
    );
  });
});
