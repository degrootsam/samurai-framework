import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { loadRawConfig } from "../config/config.js";
import type { RegisteredTestCase, TestFixtures } from "../types/test.js";
import type { OutputSink } from "../wait/output-sink.js";
import type { AuthOptions } from "./fixture-auth-options.js";
import { realPath } from "./groups.js";
import { createInputsFixture, createOutputsFixture } from "./test-io.js";
import { realDirs } from "./test-dir.js";

/** Login tests found so far, by spec file and title: a file is imported once per process */
const found = new Map<string, RegisteredTestCase>();

const isTest = (test: RegisteredTestCase, file: string, title: string) =>
  test.name === title && realPath(test.file) === file;

/**
 * The login test `ref` names: from the tests the run registered, else from its spec file, imported apart (its other
 * tests are not run). Throws `fixture "<name>": ...` when there is no such test, or when it uses fixtures of its own.
 */
export async function findLoginTest(
  fixture: string,
  ref: NonNullable<AuthOptions["test"]>,
): Promise<RegisteredTestCase> {
  // The registry imports the fixture code, so it is loaded when a login test is looked up
  const { registeredTests } = await import("./registry.js");
  const { srcDir } = realDirs((await loadRawConfig()).srcDir);
  const file = realPath(path.resolve(srcDir, ref.file));
  const key = `${file}\n${ref.title}`;
  let test =
    found.get(key) ?? registeredTests().find((t) => isTest(t, file, ref.title));
  if (!test) {
    await import(
      `${pathToFileURL(file).href}?login=${Date.now().toString(36)}`
    );
    test = registeredTests().find((t) => isTest(t, file, ref.title));
  }
  if (!test)
    throw new Error(
      `fixture "${fixture}": ${ref.file} has no test "${ref.title}" to log in with`,
    );
  if (test.extension)
    throw new Error(
      `fixture "${fixture}": the login test "${ref.title}" must be written with the plain test: it gets the built-in fixtures only`,
    );
  found.set(key, test);
  return test;
}

/** Where a login test's `outputs.save()` goes: nowhere, the login keeps no outputs */
const discard = (declared: readonly string[]): OutputSink => ({
  declares: (name) => declared.includes(name),
  set: () => {},
  values: () => ({}),
});

/** What the enclosing test gives the login test: its built-in fixtures, except the page */
export interface LoginSources {
  browser: Browser;
  browserName: TestFixtures["browserName"];
  workerIndex: number;
  env: TestFixtures["env"];
  secrets: TestFixtures["secrets"];
  isMobile: boolean;
  hasTouch: boolean;
  baseURL?: string;
}

/**
 * Runs the login test's body on `page`, with the built-in fixtures of the enclosing test and `inputs` filled with
 * `values` (the username and password). Its hooks do not run; `request` and `testInfo` are not given.
 */
export async function runLoginTest(
  test: RegisteredTestCase,
  page: Page,
  from: LoginSources,
  values: Record<string, string>,
): Promise<void> {
  const unavailable = (name: string) => () => {
    throw new Error(`${name} is not available in a login test`);
  };
  const fixtures = Object.defineProperties(
    {
      page,
      browser: from.browser,
      browserName: from.browserName,
      workerIndex: from.workerIndex,
      env: from.env,
      secrets: from.secrets,
      inputs: createInputsFixture(test.inputs, values),
      outputs: createOutputsFixture(discard(test.outputs ?? [])),
      isMobile: from.isMobile,
      hasTouch: from.hasTouch,
    },
    {
      context: { enumerable: true, get: () => page.context() },
      baseURL: { enumerable: true, get: () => from.baseURL },
      request: { enumerable: true, get: unavailable("request") },
      testInfo: { enumerable: true, get: unavailable("testInfo") },
    },
  ) as TestFixtures;
  await test.function(fixtures);
}
