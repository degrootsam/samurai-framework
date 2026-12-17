import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, it } from "node:test";
import { zstdDecompressSync } from "node:zlib";
import { io } from "../testing/cli-io.js";
import { inProjectFolder } from "../testing/cli-project.js";
import { main } from "./main.js";

const API = JSON.stringify(path.resolve("src/api.ts"));

async function samurai(argv: string[], env: Record<string, string> = {}) {
  const cli = io();
  cli.target.env = { SAMURAI_TOKEN: "smpt_x", ...env };
  const code = await main(["cloud", ...argv], cli.target);
  return { code, out: cli.out(), err: cli.err() };
}

const body = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
  });

describe("samurai cloud, from the command line", () => {
  it("exits 2 for a mistake on the command line, before anything is sent", async () => {
    const cases: [string[], RegExp][] = [
      [[], /publish or run/],
      [["deploy"], /publish or run/],
      [
        ["run", "-e", "staging", "--runs-on", "cloud"],
        /--runs-on takes hosted or company/,
      ],
      [
        ["run", "-e", "staging", "-b", "safari"],
        /--browser takes chrome or firefox/,
      ],
      [["run", "-e", "staging", "--group", "a", "--group", "b"], /one --group/],
      [["run", "-e", "staging", "--commit", "main"], /--commit/],
      [["run", "--env"], /--env/],
    ];
    for (const [argv, message] of cases) {
      const result = await samurai(argv, {
        SAMURAI_SERVER: "http://127.0.0.1:9",
      });
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.err, message, argv.join(" "));
      assert.doesNotMatch(result.err, /Couldn’t reach/, argv.join(" "));
    }
  });

  it("says when the cloud can't be reached", async () => {
    const result = await samurai(["run", "-e", "staging"], {
      SAMURAI_SERVER: "http://127.0.0.1:9/",
    });
    assert.equal(
      result.err,
      "Couldn’t reach http://127.0.0.1:9. Check SAMURAI_SERVER and your network.\n",
    );
    assert.equal(result.code, 2);
  });

  it("lists the commands and the exit codes in its help", async () => {
    const cli = io();
    assert.equal(await main(["help", "cloud"], cli.target), 0);
    assert.match(cli.out(), /--runs-on/);
    assert.match(cli.out(), /Exit codes: 0 passed/);
  });

  it("publishes the project in this folder with its facts and the CI's commit", async () => {
    const seen: { method: string; url: string; body: Buffer }[] = [];
    const server = createServer(async (req, res) => {
      const data = await body(req);
      seen.push({ method: req.method!, url: req.url!, body: data });
      const send = (status: number, value: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (req.url === "/api/ci/token")
        send(200, {
          organization: { id: "o1", name: "Harbor Digital", slug: "harbor" },
          project: { id: "p1", name: "Harbor Shop" },
          token: {
            name: "ci",
            scopes: ["publish"],
            protected: false,
            protectedLost: false,
            expiresAt: null,
          },
          projectUrl: "http://example.test/harbor/projects/p1",
        });
      else if (req.url === "/upload") send(200, {});
      else if (req.url!.endsWith("/complete"))
        send(200, {
          snapshot: {
            completedAt: new Date(2026, 11, 17, 14, 1).toISOString(),
          },
        });
      else
        send(200, {
          upload: {
            url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/upload`,
          },
        });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      const result = await inProjectFolder(
        {
          "samurai.config.ts": `import { defineConfig } from ${API};
export default defineConfig({
  srcDir: "./tests",
  browsers: ["firefox"],
  environments: { staging: { baseURL: "https://staging.example.com" }, dev: {} },
  groups: [{ name: "Checkout", tests: [{ file: "shop.spec.ts", title: "pays" }] }],
});`,
          "tests/shop.spec.ts": `import { test } from ${API};
test("pays", async () => {});
test("browses", async () => {});`,
          ".env": "SECRET=1",
        },
        () =>
          samurai(["publish"], {
            SAMURAI_SERVER: `http://127.0.0.1:${port}`,
            GITHUB_SHA: "9f3e2a1c4b5d",
            GITHUB_REF_NAME: "main",
          }),
      );
      assert.equal(result.err, "");
      assert.equal(
        result.out,
        "Published · version 17 Dec, 14:01 · 2 tests · commit 9f3e2a1\n",
      );
      assert.equal(result.code, 0);
      const declared = JSON.parse(seen[1]!.body.toString());
      assert.match(
        seen[1]!.url,
        /^\/api\/orgs\/o1\/projects\/p1\/snapshots\/[0-9a-f]{64}$/,
      );
      assert.equal(declared.testCount, 2);
      assert.deepEqual(declared.groups, ["Checkout"]);
      assert.deepEqual(declared.groupTests, { Checkout: 1 });
      assert.deepEqual(declared.browsers, ["firefox"]);
      assert.deepEqual(declared.environments, [
        {
          name: "staging",
          baseURL: "https://staging.example.com",
          protected: false,
        },
        { name: "dev", baseURL: null, protected: false },
      ]);
      assert.deepEqual(declared.ci, { commit: "9f3e2a1c4b5d", ref: "main" });
      assert.deepEqual(
        declared.files.map((f: { path: string }) => f.path).sort(),
        ["package.json", "samurai.config.ts", "tests/shop.spec.ts"],
      );
      const tar = zstdDecompressSync(seen[2]!.body);
      assert.ok(tar.includes('test("pays"'));
      assert.ok(!tar.includes("SECRET=1"));
    } finally {
      server.close();
    }
  });

  it("says nothing changed when the same version is complete already, and runs it with --publish", async () => {
    const seen: { method: string; url: string; body: Buffer }[] = [];
    const completedAt = new Date(2026, 11, 17, 14, 1).toISOString();
    const server = createServer(async (req, res) => {
      seen.push({ method: req.method!, url: req.url!, body: await body(req) });
      const send = (status: number, value: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (req.url === "/api/ci/token")
        send(200, {
          organization: { id: "o1", name: "Harbor Digital", slug: "harbor" },
          project: { id: "p1", name: "Harbor Shop" },
          token: {
            name: "ci",
            scopes: ["publish", "run"],
            protected: false,
            protectedLost: false,
            expiresAt: null,
          },
          projectUrl: "http://example.test/harbor/projects/p1",
        });
      else if (req.url!.endsWith("/jobs"))
        send(201, {
          job: {
            id: "j1",
            state: "queued",
            hosted: false,
            runId: "4833",
            position: 1,
            hostedWait: null,
          },
        });
      else send(200, { snapshot: { completedAt }, upload: null });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      const result = await inProjectFolder(
        {
          "samurai.config.ts": `import { defineConfig } from ${API};
export default defineConfig({ srcDir: "./tests", environments: { staging: {} } });`,
          "tests/shop.spec.ts": `import { test } from ${API};
test("pays", async () => {});`,
        },
        () =>
          samurai(["run", "--env", "staging", "--publish"], {
            SAMURAI_SERVER: `http://127.0.0.1:${port}`,
          }),
      );
      assert.equal(result.err, "");
      assert.equal(
        result.out,
        "Published · nothing changed since 17 Dec, 14:01\nQueued on the company’s runners · 1st in line · http://example.test/harbor/projects/p1/runs/4833\n",
      );
      assert.equal(result.code, 0);
      assert.ok(!seen.some((s) => s.url.endsWith("/complete")));
      const started = JSON.parse(seen[seen.length - 1]!.body.toString());
      assert.equal(started.snapshot, seen[1]!.url.split("/").pop());
    } finally {
      server.close();
    }
  });
});
