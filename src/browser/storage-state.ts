import type { StorageState, StorageStateCookie } from "../types/use.js";
import type { BrowserContext, Cookie, CookieInput } from "./browser-context.js";

const SAME_SITE = { Strict: "strict", Lax: "lax", None: "none" } as const;

/** The state's cookies as `context.addCookies()` takes them; `expires` of -1 (or none) is a session cookie */
export function cookiesOf(state: StorageState): CookieInput[] {
  return (state.cookies ?? []).map((cookie: StorageStateCookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    ...(cookie.path !== undefined && { path: cookie.path }),
    ...(cookie.expires !== undefined &&
      cookie.expires > 0 && { expiry: cookie.expires }),
    ...(cookie.httpOnly !== undefined && { httpOnly: cookie.httpOnly }),
    ...(cookie.secure !== undefined && { secure: cookie.secure }),
    // A browser drops SameSite=None without Secure; Chrome reports a cookie set without SameSite as None, so such a
    // cookie comes back with the browser's default
    ...(cookie.sameSite !== undefined &&
      !(cookie.sameSite === "None" && !cookie.secure) && {
        sameSite: SAME_SITE[cookie.sameSite],
      }),
  }));
}

const STATE_SAME_SITE = { strict: "Strict", lax: "Lax", none: "None" } as const;

/** A context's cookie as a `storageState` lists it; a session cookie gets `expires: -1` */
function stateCookieOf(cookie: Cookie): StorageStateCookie {
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    expires: cookie.expiry ?? -1,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    ...(cookie.sameSite !== "default" && {
      sameSite: STATE_SAME_SITE[cookie.sameSite],
    }),
  };
}

/**
 * What `context.storageState()` gives: the context's cookies, and the local storage of each http(s) origin one of its
 * open pages is on, read in that page. The shape `use.storageState` takes back.
 */
export async function storageStateOf(
  context: BrowserContext,
): Promise<StorageState> {
  const cookies = (await context.cookies()).map(stateCookieOf);
  const origins: NonNullable<StorageState["origins"]> = [];
  for (const page of context.pages()) {
    let origin: string;
    try {
      const url = new URL(await page.url());
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      origin = url.origin;
    } catch {
      continue;
    }
    if (origins.some((o) => o.origin === origin)) continue;
    const localStorage = await page.evaluate(() =>
      Object.keys(window.localStorage).map((name) => ({
        name,
        value: window.localStorage.getItem(name) ?? "",
      })),
    );
    origins.push({ origin, localStorage });
  }
  return { cookies, origins };
}

/** Puts a saved session into `context`: its cookies, then each origin's local storage (what `use.storageState` does) */
export async function restoreStorageState(
  context: BrowserContext,
  state: StorageState,
): Promise<void> {
  const cookies = cookiesOf(state);
  if (cookies.length > 0) await context.addCookies(cookies);
  for (const { origin, localStorage } of state.origins ?? []) {
    if (localStorage.length === 0) continue;
    await writeLocalStorage(context, origin, localStorage);
  }
}

/**
 * Local storage belongs to an origin, so the browser has to be on it: a scratch tab opens the origin (the request is
 * answered here, it never reaches the network), writes the entries and closes again.
 */
async function writeLocalStorage(
  context: BrowserContext,
  origin: string,
  entries: { name: string; value: string }[],
): Promise<void> {
  const tab = await context.newPage();
  try {
    await tab.route(`${origin}/**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
    );
    await tab.navigateTo(`${origin}/`);
    await tab.evaluate(
      (items: { name: string; value: string }[]) =>
        items.forEach(({ name, value }) => localStorage.setItem(name, value)),
      entries,
    );
  } finally {
    await tab.close();
  }
}
