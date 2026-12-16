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
