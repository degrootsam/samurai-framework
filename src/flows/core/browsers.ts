import type { SupportedBrowser } from "../../types/browser.js";

/**
 * Every browser a config may name, in the order the messages list them. Pure, so the config's checks and the step
 * codec (a step limited to some browsers) share the one list.
 */
export const BROWSER_NAMES: readonly SupportedBrowser[] = ["firefox", "chrome"];
