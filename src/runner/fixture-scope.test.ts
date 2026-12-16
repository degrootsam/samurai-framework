import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestFixtures } from "../types/test.js";
import { extendLayers } from "./fixture-defs.js";
import { FixtureScope } from "./fixture-scope.js";
import { FixtureSetupError } from "./fixture-start.js";
import { runWithEachHooks } from "./hooks.js";
import { addHook, newSuite } from "./suite.js";

const builtIn = {
  page: "page",
  baseURL: "http://x",
  browserName: "firefox",
} as unknown as TestFixtures;
const scopeOf = (defs: object) =>
  new FixtureScope(extendLayers(undefined, defs), builtIn);
const body = (fn: (f: any) => unknown) => fn as (...a: never[]) => unknown;

/** A fixture that logs its setup and teardown */
const logged =
  (log: string[], name: string, value: unknown = name) =>
  async ({}: any, use: (v: unknown) => Promise<void>) => {
    log.push(`+${name}`);
    await use(value);
    log.push(`-${name}`);
  };

test("fixtures are lazy: only the ones a function destructures are set up", async () => {
  const log: string[] = [];
  const scope = scopeOf({ a: logged(log, "a"), b: logged(log, "b") });
  await scope.prepare(body(async ({ b }: any) => b));
  assert.deepEqual(log, ["+b"]);
  assert.equal((scope.fixtures as any).b, "b");
  assert.equal((scope.fixtures as any).a, undefined);
  await scope.teardown(1000);
});

test("dependencies are set up first and torn down last-first; built-ins arrive as values", async () => {
  const log: string[] = [];
  const scope = scopeOf({
    top: async ({ mid, baseURL }: any, use: any) => {
      log.push(`+top(${mid},${baseURL})`);
      await use("top");
      log.push("-top");
    },
    mid: async ({ leaf }: any, use: any) => {
      log.push(`+mid(${leaf})`);
      await use("mid");
      log.push("-mid");
    },
    leaf: logged(log, "leaf"),
  });
  await scope.prepare(body(async ({ top }: any) => top));
  assert.equal(await scope.teardown(1000), undefined);
  assert.deepEqual(log, [
    "+leaf",
    "+mid(leaf)",
    "+top(mid,http://x)",
    "-top",
    "-mid",
    "-leaf",
  ]);
});

test("a fixture is set up once however many ask, and hooks and body share the instance", async () => {
  let made = 0;
  const scope = scopeOf({
    counter: async ({}: any, use: any) => {
      await use({ id: ++made });
    },
    other: async ({ counter }: any, use: any) => use(counter),
  });
  const seen: unknown[] = [];
  const suite = newSuite();
  addHook(
    suite,
    "beforeEach",
    async ({ counter }: any) => void seen.push(counter),
  );
  addHook(
    suite,
    "afterEach",
    async ({ counter, other }: any) => void seen.push(counter, other),
  );
  await runWithEachHooks(
    suite,
    scope.fixtures,
    new AbortController().signal,
    async () => {
      await scope.prepare(body(async ({ counter }: any) => counter));
      seen.push((scope.fixtures as any).counter);
    },
    undefined,
    scope,
  );
  await scope.teardown(1000);
  assert.equal(made, 1);
  assert.equal(new Set(seen).size, 1);
  assert.equal(seen.length, 4);
});

test("auto fixtures run for every test without being asked, before beforeEach", async () => {
  const log: string[] = [];
  const scope = scopeOf({
    auto: [logged(log, "auto"), { auto: true }],
    lazy: logged(log, "lazy"),
  });
  const suite = newSuite();
  addHook(suite, "beforeEach", async () => void log.push("beforeEach"));
  addHook(suite, "afterEach", async () => void log.push("afterEach"));
  await runWithEachHooks(
    suite,
    scope.fixtures,
    new AbortController().signal,
    async () => void log.push("body"),
    undefined,
    scope,
  );
  await scope.teardown(1000);
  assert.deepEqual(log, ["+auto", "beforeEach", "body", "afterEach", "-auto"]);
});

test("teardown still runs when the test failed, and a teardown error is returned after the others ran", async () => {
  const log: string[] = [];
  const scope = scopeOf({
    a: logged(log, "a"),
    b: async ({}: any, use: any) => {
      await use(1);
      throw new Error("cleanup broke");
    },
    c: logged(log, "c"),
  });
  const suite = newSuite();
  await assert.rejects(
    runWithEachHooks(
      suite,
      scope.fixtures,
      new AbortController().signal,
      async () => {
        await scope.prepare(body(async ({ a, b, c }: any) => [a, b, c]));
        throw new Error("test failed");
      },
      undefined,
      scope,
    ),
    /test failed/,
  );
  const error = await scope.teardown(1000);
  assert.match(
    error?.message ?? "",
    /^fixture "b" teardown failed: cleanup broke$/,
  );
  assert.deepEqual(log, ["+a", "+c", "-c", "-a"]);
});

test("a teardown that hangs ends at the limit", async () => {
  const scope = scopeOf({
    stuck: async ({}: any, use: any) => {
      await use(1);
      await new Promise(() => {});
    },
  });
  await scope.prepare(body(async ({ stuck }: any) => stuck));
  const error = await scope.teardown(20);
  assert.match(
    error?.message ?? "",
    /fixture "stuck" teardown failed: timed out/,
  );
});

test("a setup error names the fixture, a dependency's error is not wrapped twice, and later asks fail the same way", async () => {
  const scope = scopeOf({
    bad: async () => {
      throw new Error("no server");
    },
    needsBad: async ({ bad }: any, use: any) => use(bad),
  });
  const ask = () => scope.prepare(body(async ({ needsBad }: any) => needsBad));
  await assert.rejects(
    ask(),
    (e: Error) =>
      e instanceof FixtureSetupError &&
      e.message === 'fixture "bad" setup failed: no server',
  );
  await assert.rejects(ask(), /fixture "bad" setup failed: no server/);
  assert.equal(await scope.teardown(1000), undefined);
});

test("a setup that never calls use(), or calls it twice, is an error", async () => {
  const never = scopeOf({ n: async () => {} });
  await assert.rejects(
    never.prepare(body(async ({ n }: any) => n)),
    /fixture "n" setup failed: the setup never called use/,
  );
  const twice = scopeOf({
    t: async ({}: any, use: any) => {
      await use(1);
      await use(2);
    },
  });
  await twice.prepare(body(async ({ t }: any) => t));
  assert.match(
    (await twice.teardown(1000))?.message ?? "",
    /use\(\) was called twice/,
  );
});

test("an unknown fixture name in a function is an error, built-ins and bare parameters are not", async () => {
  const scope = scopeOf({ a: 1 });
  await assert.rejects(
    scope.prepare(body(async ({ nope }: any) => nope)),
    /^Error: extend\(\): unknown fixture "nope"$/,
  );
  await scope.prepare(body(async ({ page, a }: any) => [page, a]));
  await scope.prepare(body(async (f: any) => f));
  assert.equal((scope.fixtures as any).a, 1);
});

test("value fixtures and overrides: a custom fixture replaces the built-in, and may use it", async () => {
  const layers = extendLayers(
    extendLayers(undefined, {
      baseURL: "http://custom",
      page: async ({ page }: any, use: any) => use(`${page}+1`),
    }),
    { page: async ({ page }: any, use: any) => use(`${page}+2`) },
  );
  const scope = new FixtureScope(layers, builtIn);
  assert.equal(scope.fixtures.baseURL, "http://x");
  await scope.prepare(body(async ({ page, baseURL }: any) => [page, baseURL]));
  assert.equal(scope.fixtures.page as unknown, "page+1+2");
  assert.equal(scope.fixtures.baseURL, "http://custom");
  assert.equal(await scope.teardown(1000), undefined);
});

const withRun = (
  defs: object,
  run: ConstructorParameters<typeof FixtureScope>[2],
) => new FixtureScope(extendLayers(undefined, defs), builtIn, run);

test("attached fixtures are set up with the auto ones, before anything asks for them", async () => {
  const log: string[] = [];
  const scope = withRun(
    {
      a: logged(log, "a"),
      b: logged(log, "b"),
      c: [logged(log, "c"), { auto: true }],
    },
    { attach: ["b"] },
  );
  await scope.prepareAuto();
  assert.deepEqual(log, ["+c", "+b"]);
  await scope.teardown(1000);
});

test("an option fixture is its default with the values from use over it, key by key", async () => {
  const defs = {
    orderOptions: [{ items: 1, paid: true }, { option: true }],
    order: async ({ orderOptions }: any, use: any) => use(orderOptions),
  };
  const plain = withRun(defs, {});
  await plain.prepare(body(async ({ order }: any) => order));
  assert.deepEqual((plain.fixtures as any).order, { items: 1, paid: true });
  const set = withRun(defs, { options: { orderOptions: { items: 2 } } });
  await set.prepare(body(async ({ order }: any) => order));
  assert.deepEqual((set.fixtures as any).order, { items: 2, paid: true });
});

test("secret and variable fields are resolved before the fixture gets its options", async () => {
  const layers = extendLayers(undefined, {
    loginOptions: [
      { user: "", password: "", nested: { host: "" }, plain: "x" },
      {
        option: true,
        fields: [
          { path: "user", type: "variable" },
          { path: "password", type: "secret" },
          { path: "nested.host", type: "variable" },
          { path: "plain", type: "text" },
        ],
      },
    ],
    login: async ({ loginOptions }: any, use: any) => use(loginOptions),
  });
  const base = {
    ...builtIn,
    env: { customerEmail: "sam@example.test", apiHost: "api.test" },
    secrets: { CUSTOMER_PW: "hunter2" },
  } as unknown as TestFixtures;
  const scope = new FixtureScope(layers, base, {
    options: {
      loginOptions: {
        user: "customerEmail",
        password: "CUSTOMER_PW",
        nested: { host: "apiHost" },
      },
    },
  });
  await scope.prepare(body(async ({ login }: any) => login));
  assert.deepEqual((scope.fixtures as any).login, {
    user: "sam@example.test",
    password: "hunter2",
    nested: { host: "api.test" },
    plain: "x",
  });
});

test("a fixture the environment turns off skips the test, by name or as a dependency", async () => {
  const disabled = new Map([
    ["order", "Fixture order is turned off in production"],
  ]);
  const defs = {
    order: async ({}: any, use: any) => use(1),
    receipt: async ({ order }: any, use: any) => use(order),
    other: 2,
  };
  const asked = withRun(defs, { disabled });
  await assert.rejects(
    asked.prepare(body(async ({ order }: any) => order)),
    (err: any) =>
      err.name === "SkipSignal" &&
      err.reason === "Fixture order is turned off in production",
  );
  const viaDependency = withRun(defs, { disabled });
  await assert.rejects(
    viaDependency.prepare(body(async ({ receipt }: any) => receipt)),
    (err: any) => err.name === "SkipSignal",
  );
  const unrelated = withRun(defs, { disabled });
  await unrelated.prepare(body(async ({ other }: any) => other));
  const attached = withRun(defs, { disabled, attach: ["order"] });
  await assert.rejects(
    attached.prepareAuto(),
    (err: any) => err.name === "SkipSignal",
  );
});

test("a rest entry sets every custom fixture up", async () => {
  const log: string[] = [];
  const scope = scopeOf({ a: logged(log, "a"), b: logged(log, "b") });
  await scope.prepare(body(async ({ ...all }: any) => all));
  assert.deepEqual(log, ["+a", "+b"]);
  await scope.teardown(1000);
});

test("onFixture hears each fixture start and finish its setup and its teardown, with its outputs", async () => {
  const events: unknown[] = [];
  const scope = new FixtureScope(
    extendLayers(undefined, {
      order: [
        async ({}: any, use: any) => use({ id: 4812, token: "t" }),
        {
          outputs: [{ name: "id" }, { name: "token", secret: true }],
        },
      ],
      broken: async () => {
        throw new Error("POST /orders returned 422");
      },
    }),
    builtIn,
    { onFixture: (event) => events.push(event) },
  );
  await scope.prepare(body(async ({ order }: any) => order));
  await assert.rejects(scope.prepare(body(async ({ broken }: any) => broken)));
  await scope.teardown(1000);
  const plain = events.map(({ durationMs, ...rest }: any) => {
    assert.equal(
      durationMs === undefined,
      rest.status === "running",
      "a finished phase says how long it took",
    );
    return rest;
  });
  assert.deepEqual(plain, [
    { name: "order", phase: "setup", status: "running" },
    {
      name: "order",
      phase: "setup",
      status: "passed",
      outputs: { id: 4812 },
      secretOutputs: ["token"],
    },
    { name: "broken", phase: "setup", status: "running" },
    {
      name: "broken",
      phase: "setup",
      status: "failed",
      error: "POST /orders returned 422",
    },
    { name: "order", phase: "teardown", status: "running" },
    { name: "order", phase: "teardown", status: "passed" },
  ]);
});

test("omit leaves a fixture out: it is not set up and the test gets undefined", async () => {
  const log: string[] = [];
  const scope = new FixtureScope(
    extendLayers(undefined, {
      order: logged(log, "order"),
      customer: logged(log, "customer"),
    }),
    builtIn,
    { attach: ["order"], omit: new Set(["order"]) },
  );
  await scope.prepareAuto();
  await scope.prepare(
    body(async ({ order, customer }: any) => [order, customer]),
  );
  assert.deepEqual(log, ["+customer"]);
  assert.equal((scope.fixtures as any).order, undefined);
  await scope.teardown(1000);
});
