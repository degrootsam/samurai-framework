import type Page from "../browser/page.js";
import { locatorFromSpec } from "../steps/build.js";
import { locatorFromSource } from "../steps/locator-source.js";
import type { AuthCheck } from "./fixture-auth-options.js";
import { reportFixture } from "./fixture-check-sink.js";

const pathOf = (url: URL) => url.pathname.replace(/\/+$/, "") || "/";

/**
 * Whether the session on `page`'s context works: `url` opens without being sent elsewhere (a login page), or the
 * element `locator` shows on the site's start page within `timeout`. Returns the reason when it does not.
 * `locator` is locator code (`getByRole("button", { name: "Log out" })`, as Pick login check writes it) or a css
 * or xpath selector.
 */
export async function checkSession(
  page: Page,
  check: AuthCheck,
  baseURL: string | undefined,
  timeout: number,
): Promise<string | undefined> {
  const failed = await checkOnce(page, check, baseURL, timeout);
  reportFixture(
    failed === undefined
      ? `check passed: ${"url" in check ? check.url : check.locator}`
      : `check failed: ${failed}`,
  );
  return failed;
}

async function checkOnce(
  page: Page,
  check: AuthCheck,
  baseURL: string | undefined,
  timeout: number,
): Promise<string | undefined> {
  if ("url" in check) {
    await page.goto(check.url);
    const landed = new URL(await page.url());
    const wanted = new URL(check.url, baseURL ?? landed);
    return pathOf(landed) === pathOf(wanted)
      ? undefined
      : `${check.url} sent the browser to ${landed.pathname}`;
  }
  await page.goto(baseURL ?? "/");
  try {
    const spec = locatorFromSource(check.locator);
    const locator = spec
      ? locatorFromSpec(page, spec)
      : page.locator(check.locator);
    await locator.waitFor({ state: "visible", timeout });
    return undefined;
  } catch {
    return `${check.locator} did not show`;
  }
}
