import { loadRawConfig, projectDir } from "../config/config.js";
import { projectFixtureCatalog } from "../runner/project-fixtures.js";
import type { RunDeps } from "./run.js";
import type { AiModule } from "./sdk-tools.js";
import type { BaseAgentOptions } from "./types.js";

/** The `ai` package, which a run needs and the framework only has as an optional peer */
export async function loadAi(deps: RunDeps): Promise<AiModule> {
  try {
    return await (deps.importAi ?? (() => import("ai")))();
  } catch (error) {
    const missing = (error as { code?: string }).code;
    throw new Error(
      missing === "ERR_MODULE_NOT_FOUND" || deps.importAi
        ? 'agent(): the "ai" package is not installed. Install it, and a provider package for your model, with: npm install ai zod @ai-sdk/anthropic'
        : `agent(): could not load the "ai" package: ${(error as Error).message}`,
    );
  }
}

/** The fixtures of the project's config, for the prompt; the agent works without them */
export async function fixturesOf(options: BaseAgentOptions) {
  try {
    const config = options.config ?? (await loadRawConfig());
    return projectFixtureCatalog(config, projectDir());
  } catch {
    return [];
  }
}
