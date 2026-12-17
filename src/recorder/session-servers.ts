import type { RunSettings } from "../config/run-settings.js";
import { webServersOf } from "../config/web-server-options.js";
import { startWebServers } from "../runner/web-server.js";
import type { SamuraiTestConfig } from "../types/config.js";

/**
 * Runs `work` with the config's `webServer`s up, as a run has them, except that a server that already answers is
 * always used as it is (whatever `reuseExistingServer` says: a person often has the app running while recording).
 * One that doesn't answer is started first and stopped after `work`, also when it throws. When the settings have no
 * `baseURL`, the first server's address becomes it. A server that fails to start throws `webServer(): ...` before
 * `work` runs.
 */
export async function withRecordingServers<T>(
  recording: {
    config: SamuraiTestConfig;
    settings: RunSettings;
    projectDir: string;
    signal?: AbortSignal | undefined;
  },
  work: () => Promise<T>,
): Promise<T> {
  const { config, settings, projectDir, signal } = recording;
  const servers = webServersOf(config).map((server) => ({
    ...server,
    reuseExistingServer: true,
  }));
  if (servers.length === 0) return work();
  const running = await startWebServers(servers, { projectDir, signal });
  try {
    if (settings.baseURL === undefined && running.baseURL !== undefined)
      settings.baseURL = running.baseURL;
    return await work();
  } finally {
    await running.stop();
  }
}
