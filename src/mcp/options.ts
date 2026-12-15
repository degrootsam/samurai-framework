import type { ProjectOptions } from "../runner/project.js";
import type { SupportedBrowser } from "../types/browser.js";

/** How `samurai mcp` was started: the project, its environment, and the rules for the browser it opens */
export interface McpOptions extends ProjectOptions {
  /** The browser `open_browser` starts when the call names none. @default the first of the project's browsers */
  browser?: SupportedBrowser;
  /** The browser's debugging port, for the session and for `run_tests`. @default 9223 */
  port?: number;
  /** Hide the session's browser. Without it the session shows a window, as `samurai generate` does; `run_tests` follows the config */
  headless?: boolean;
  /** Sites the browser may open besides the environment's `baseURL` (`--yes-origin`), as origins */
  allowedOrigins?: string[];
  /** Secrets `use_secret` may type, by name (`--secret`); their values are read here and never sent */
  secrets?: string[];
  /** The sites each secret is typed on (`--secret-site`); a secret not listed only on the environment's `baseURL` */
  secretSites?: Record<string, string[]>;
  /** CSS selectors of fields whose value a snapshot never shows (`--secret-field`) */
  secretFields?: string[];
}
