import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publishPacked, readToken, startJob, type TokenInfo } from "./calls.js";
import { CloudRefused, CloudUnreachable, type CloudClient } from "./client.js";
import type { PackedProject } from "./project.js";

const info = {
  organization: { id: "o1", name: "Harbor Digital", slug: "harbor-digital" },
  project: { id: "p1", name: "Harbor Shop" },
} as TokenInfo;

/** A fake cloud: each call answers the next of `answers`, and is remembered */
function cloud(answers: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const client: CloudClient = {
    server: "https://cloud.test",
    token: "smpt_x",
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }) as typeof fetch,
  };
  return { client, calls };
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

const packed: PackedProject = {
  archive: Buffer.from("zst"),
  sha: "a".repeat(64),
  declaration: { testCount: 3 } as PackedProject["declaration"],
};

describe("the cloud calls of a token", () => {
  it("sends the token and reads where it belongs", async () => {
    const { client, calls } = cloud([json(200, info)]);
    assert.deepEqual(await readToken(client), info);
    assert.equal(calls[0]!.url, "https://cloud.test/api/ci/token");
    const headers = calls[0]!.init.headers as Record<string, string>;
    assert.equal(headers.authorization, "Bearer smpt_x");
    assert.equal(headers.origin, "https://cloud.test");
  });

  it("publishes: declares, uploads to the signed address and completes", async () => {
    const { client, calls } = cloud([
      json(200, {
        upload: { url: "https://bucket.test/x", headers: { a: "b" } },
      }),
      new Response(null, { status: 200 }),
      json(200, { snapshot: { completedAt: "2026-12-17T14:01:00.000Z" } }),
    ]);
    assert.deepEqual(await publishPacked(client, info, packed), {
      completedAt: "2026-12-17T14:01:00.000Z",
      changed: true,
    });
    assert.deepEqual(
      calls.map((c) => `${c.init.method} ${c.url}`),
      [
        `PUT https://cloud.test/api/orgs/o1/projects/p1/snapshots/${packed.sha}`,
        "PUT https://bucket.test/x",
        `POST https://cloud.test/api/orgs/o1/projects/p1/snapshots/${packed.sha}/complete`,
      ],
    );
    assert.deepEqual(JSON.parse(calls[0]!.init.body as string), {
      testCount: 3,
    });
  });

  it("sends nothing when the same content is published already, and says since when", async () => {
    const { client, calls } = cloud([
      json(200, {
        snapshot: { completedAt: "2026-12-17T14:01:00.000Z" },
        upload: null,
      }),
    ]);
    assert.deepEqual(await publishPacked(client, info, packed), {
      completedAt: "2026-12-17T14:01:00.000Z",
      changed: false,
    });
    assert.equal(calls.length, 1);
  });

  it("completes a version declared before whose files are there, without sending them again", async () => {
    const { client, calls } = cloud([
      json(200, { snapshot: { completedAt: null }, upload: null }),
      json(200, { snapshot: { completedAt: "2026-12-17T14:01:00.000Z" } }),
    ]);
    assert.deepEqual(await publishPacked(client, info, packed), {
      completedAt: "2026-12-17T14:01:00.000Z",
      changed: true,
    });
    assert.equal(calls.length, 2);
  });

  it("a refusal carries the cloud's code and words; no answer is unreachable", async () => {
    const refusing = cloud([
      json(429, { error: "Too many.", code: "queue_full" }),
    ]);
    await assert.rejects(
      startJob(refusing.client, info, {
        environment: "staging",
        target: "any-company-runner",
      }),
      (e: unknown) =>
        e instanceof CloudRefused &&
        e.status === 429 &&
        e.body.code === "queue_full",
    );
    await assert.rejects(
      readToken(cloud([new TypeError("fetch failed")]).client),
      CloudUnreachable,
    );
    await assert.rejects(
      readToken(cloud([new Response("<html>", { status: 502 })]).client),
      CloudUnreachable,
    );
  });
});
