/**
 * The browser permissions `use.permissions` can grant, in the order a list of them is shown. Pure, so the app's
 * renderer, the step codec and the config's checks share the one list.
 */
export const BROWSER_PERMISSIONS = [
  "geolocation",
  "notifications",
  "camera",
  "microphone",
  "clipboard-read",
  "clipboard-write",
] as const;

/** A browser permission `use.permissions` grants */
export type BrowserPermission = (typeof BROWSER_PERMISSIONS)[number];

/** Whether `name` is one of `BROWSER_PERMISSIONS` */
export const isBrowserPermission = (name: unknown): name is BrowserPermission =>
  (BROWSER_PERMISSIONS as readonly unknown[]).includes(name);
