import type { Browser } from "../browser/browser.js";
import type Page from "../browser/page.js";
import { restoreStorageState } from "../browser/storage-state.js";
import { projectDir } from "../config/config.js";
import {
  IMPLICIT_ENVIRONMENT,
  peekRunSettings,
} from "../config/run-settings.js";
import type { StorageState } from "../types/use.js";
import { checkSession } from "./fixture-auth-check.js";
import { reportFixture, summarizeFixture } from "./fixture-check-sink.js";
import {
  findLoginTest,
  runLoginTest,
  type LoginSources,
} from "./fixture-auth-login.js";
import {
  authOptions,
  resolveRef,
  type AuthOptions,
} from "./fixture-auth-options.js";
import type { FixtureDef } from "./fixture-defs.js";
import { optionsIn, type FixtureFile } from "./fixture-files.js";
import { readSession, sessionFile, writeSession } from "./fixture-sessions.js";

/** The built-in fixtures an `auth` fixture reads: the test's page, and what its login test gets */
const DEPS = [
  "page",
  "browser",
  "browserName",
  "workerIndex",
  "env",
  "secrets",
  "isMobile",
  "hasTouch",
];

/** Runs `work` on a page of a fresh context of `browser`, which is closed afterwards */
async function inFreshContext<T>(
  browser: Browser,
  work: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext();
  try {
    return await work(await context.newPage());
  } finally {
    await context.close();
  }
}

/**
 * A session that works: the saved one while it is young enough and its check passes, else a new one from running
 * the login test in a fresh context (saved again when sessions are reused). Throws when the login does not pass the check.
 */
async function sessionFor(
  name: string,
  options: AuthOptions,
  from: LoginSources,
  values: Record<string, string>,
): Promise<StorageState> {
  const settings = peekRunSettings();
  const environment = settings?.environment ?? IMPLICIT_ENVIRONMENT;
  const timeout = settings?.expectTimeout ?? 5000;
  const check = (page: Page) =>
    options.check
      ? checkSession(page, options.check, from.baseURL, timeout)
      : Promise.resolve(undefined);
  // What the check's setup says: without a check there is none to have passed
  const done = (how: string) =>
    summarizeFixture(options.check ? `${how}, check passed` : how);
  const file = sessionFile(projectDir(), environment, name);
  if (options.reuseSession) {
    const saved = readSession(file, options.maxAgeMinutes);
    if (
      saved &&
      (await inFreshContext(from.browser, async (page) => {
        await restoreStorageState(page.context(), saved);
        return (await check(page)) === undefined;
      }))
    ) {
      reportFixture("restored the saved session");
      done("Restored session");
      return saved;
    }
  }
  if (!options.test)
    throw new Error(
      `fixture "${name}" has no login test: pick one in its options.test`,
    );
  const test = await findLoginTest(name, options.test);
  const state = await inFreshContext(from.browser, async (page) => {
    await runLoginTest(test, page, from, values);
    reportFixture(`logged in with "${test.name}"`);
    // A login often ends on the click that submits it: let that navigation and its requests finish first
    await page
      .waitForLoadState("networkidle", { timeout })
      .catch(() => undefined);
    const failed = await check(page);
    if (failed)
      throw new Error(
        `fixture "${name}": the login test "${options.test?.title}" ran, but the check failed: ${failed}`,
      );
    return page.context().storageState();
  });
  if (options.reuseSession) writeSession(projectDir(), file, state);
  done("Logged in");
  return state;
}

/**
 * An `auth` fixture: before the test, the test's context gets a logged-in session, the saved one or a new one from the
 * login test (`.samurai/sessions/<environment>/<name>.json`). Its value is `{ username }`.
 */
export function authFixture(fixture: FixtureFile): FixtureDef {
  // Checked now for every environment, so a broken file refuses the run instead of one test
  authOptions(fixture, fixture.options);
  for (const environment of Object.keys(fixture.environments))
    authOptions(fixture, optionsIn(fixture, environment));
  const secretUsername = (environment: string) =>
    "secret" in
    (authOptions(fixture, optionsIn(fixture, environment)).username ?? {});
  return {
    name: fixture.name,
    auto: false,
    deps: DEPS,
    scope: "test",
    option: false,
    outputs: [
      {
        name: "username",
        // A username kept as a secret in any environment stays out of reports
        ...([...Object.keys(fixture.environments), ""].some(secretUsername) && {
          secret: true,
        }),
      },
    ],
    ...(fixture.label !== undefined && { label: fixture.label }),
    ...(fixture.icon !== undefined && { icon: fixture.icon }),
    ...(fixture.description !== undefined && {
      description: fixture.description,
    }),
    setup: async (args, use) => {
      const settings = peekRunSettings();
      const environment = settings?.environment ?? IMPLICIT_ENVIRONMENT;
      const options = authOptions(fixture, optionsIn(fixture, environment));
      const from: LoginSources = {
        browser: args.browser as Browser,
        browserName: args.browserName as LoginSources["browserName"],
        workerIndex: args.workerIndex as number,
        env: args.env as LoginSources["env"],
        secrets: args.secrets as LoginSources["secrets"],
        isMobile: args.isMobile as boolean,
        hasTouch: args.hasTouch as boolean,
        ...(settings?.baseURL !== undefined && { baseURL: settings.baseURL }),
      };
      const values: Record<string, string> = {};
      if (options.username)
        values.username = resolveRef(options.username, from.env, from.secrets);
      if (options.password)
        values.password = resolveRef(options.password, from.env, from.secrets);
      const state = await sessionFor(fixture.name, options, from, values);
      await restoreStorageState((args.page as Page).context(), state);
      await use(
        values.username === undefined ? {} : { username: values.username },
      );
    },
  };
}
