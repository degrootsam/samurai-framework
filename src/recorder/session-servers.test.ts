import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { RunSettings } from "../config/run-settings.js";
import type { SamuraiTestConfig } from "../types/config.js";
import { answers } from "../runner/wait-for-url.js";
import { withRecordingServers } from "./session-servers.js";

const dir = mkdtempSync(path.join(tmpdir(), "samurai-record-servers-"));

const settings = (baseURL?: string): RunSettings => ({
  environment: "default",
  timeout: 1000,
  expectTimeout: 1000,
  variables: {},
  headless: true,
  ...(baseURL !== undefined && { baseURL }),
});

const recording = (config: SamuraiTestConfig, s = settings()) => ({
  config,
  settings: s,
  projectDir: dir,
});

async function freePort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const SERVER = `require("node:http").createServer((q, r) => r.end("ok")).listen(Number(process.argv[2]));`;
const serverCommand = (port: number) => {
  const file = path.join(dir, "server.cjs");
  writeFileSync(file, SERVER);
  return `node "${file}" ${port}`;
};

describe("withRecordingServers", () => {
  it("runs the work as is without a webServer", async () => {
    assert.equal(await withRecordingServers(recording({}), async () => 7), 7);
  });

  it("starts a server that doesn't answer, sets the base URL, and stops it after", async () => {
    const port = await freePort();
    const s = settings();
    const during = await withRecordingServers(
      recording(
        { webServer: { command: serverCommand(port), port, timeout: 15000 } },
        s,
      ),
      async () => answers({ port }),
    );
    assert.equal(during, true);
    assert.equal(s.baseURL, `http://localhost:${port}`);
    assert.equal(await answers({ port }), false);
  });

  it("keeps a configured base URL", async () => {
    const port = await freePort();
    const s = settings("https://app.example.com");
    await withRecordingServers(
      recording(
        { webServer: { command: serverCommand(port), port, timeout: 15000 } },
        s,
      ),
      async () => undefined,
    );
    assert.equal(s.baseURL, "https://app.example.com");
  });

  it("uses a running server without reuseExistingServer, and leaves it up", async () => {
    const port = await freePort();
    const own = http.createServer((_, res) => res.end("ok"));
    await new Promise<void>((resolve) => own.listen(port, resolve));
    try {
      await withRecordingServers(
        recording({
          webServer: { command: "exit 1", port, timeout: 2000 },
        }),
        async () => undefined,
      );
      assert.equal(await answers({ port }), true);
    } finally {
      await new Promise((resolve) => own.close(resolve));
    }
  });

  it("stops the server when the work throws", async () => {
    const port = await freePort();
    await assert.rejects(
      withRecordingServers(
        recording({
          webServer: { command: serverCommand(port), port, timeout: 15000 },
        }),
        async () => {
          throw new Error("recording failed");
        },
      ),
      /recording failed/,
    );
    assert.equal(await answers({ port }), false);
  });

  it("fails before the work when a server can't start", async () => {
    let ran = false;
    await assert.rejects(
      withRecordingServers(
        recording({
          webServer: {
            command: "exit 3",
            port: await freePort(),
            timeout: 5000,
          },
        }),
        async () => void (ran = true),
      ),
      /^Error: webServer\(\): the process exited/,
    );
    assert.equal(ran, false);
  });
});
