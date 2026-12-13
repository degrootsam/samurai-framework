import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseRunnerFlags, parseRunOverrides } from "./args.js";
import { parseCommandLine } from "./parse.js";

describe("parseRunOverrides", () => {
  test("reads --env, --timeout and --expect-timeout", () => {
    assert.deepEqual(
      parseRunOverrides([
        "--env",
        "dev",
        "--timeout",
        "1000",
        "--expect-timeout=200",
      ]),
      {
        environment: "dev",
        timeout: 1000,
        expectTimeout: 200,
      },
    );
  });

  test("falls back to SAMURAI_ENV", () => {
    assert.deepEqual(parseRunOverrides([], { SAMURAI_ENV: "staging" }), {
      environment: "staging",
    });
    assert.deepEqual(
      parseRunOverrides(["--env", "dev"], { SAMURAI_ENV: "staging" }),
      { environment: "dev" },
    );
  });

  test("nothing given is no overrides", () => {
    assert.deepEqual(parseRunOverrides([], {}), {});
  });

  test("rejects bad overrides", () => {
    assert.throws(() => parseRunOverrides(["--env"]), /--env/);
    assert.throws(() => parseRunOverrides(["--timeout", "abc"]), {
      message: '--timeout must be a whole number of milliseconds, got "abc"',
    });
    // A value starting with "-" must use "=" (parseArgs treats "--timeout -5" as a missing value)
    assert.throws(
      () => parseRunOverrides(["--timeout=-5"]),
      /--timeout must be a whole number/,
    );
    assert.throws(
      () => parseRunOverrides(["--expect-timeout", ""]),
      /--expect-timeout must be a whole number/,
    );
  });
});

describe("parseRunnerFlags", () => {
  test("reads headless, port, grep and repeated files", () => {
    assert.deepEqual(
      parseRunnerFlags([
        "--headless",
        "--port",
        "9300",
        "--grep",
        "login",
        "--group",
        "smoke",
        "--file",
        "a.spec.ts",
        "--file",
        "b.spec.ts",
      ]),
      {
        headless: true,
        port: 9300,
        grep: "login",
        group: "smoke",
        files: ["a.spec.ts", "b.spec.ts"],
      },
    );
    assert.deepEqual(parseRunnerFlags([]), {});
  });

  test("reads --browser, repeatable, and refuses unknown or repeated names", () => {
    assert.deepEqual(parseRunnerFlags(["--browser", "chrome"]), {
      browsers: ["chrome"],
    });
    assert.deepEqual(
      parseRunnerFlags(["--browser", "firefox", "--browser", "chrome"]),
      { browsers: ["firefox", "chrome"] },
    );
    assert.throws(
      () => parseRunnerFlags(["--browser", "edge"]),
      /Unknown browser "edge" in --browser\. Choose firefox or chrome\./,
    );
    assert.throws(
      () => parseRunnerFlags(["--browser", "chrome", "--browser", "chrome"]),
      /listed twice in --browser/,
    );
  });

  test("reads --group, repeatable: one name stays a string, more become a list", () => {
    assert.deepEqual(parseRunnerFlags(["--group", "phone"]), {
      group: "phone",
    });
    assert.deepEqual(
      parseRunnerFlags(["--group", "phone", "--group", "desktop"]),
      { group: ["phone", "desktop"] },
    );
  });

  test("takes values that were parsed already, so a command line is parsed once", () => {
    const parsed = parseCommandLine(["--group", "smoke", "--env", "dev"]);
    assert.deepEqual(parseRunnerFlags(parsed.values), { group: "smoke" });
    assert.deepEqual(parseRunOverrides(parsed.values), { environment: "dev" });
  });

  test("reads --workers as typed, and refuses what is not a count or a percentage", () => {
    assert.deepEqual(parseRunnerFlags(["--workers", "4"]), { workers: "4" });
    assert.deepEqual(parseRunnerFlags(["--workers", "50%"]), {
      workers: "50%",
    });
    for (const bad of ["0", "abc", "1.5", "150%", ""])
      assert.throws(
        () => parseRunnerFlags(["--workers", bad]),
        new RegExp(
          `--workers must be a whole number from 1 or a percentage like 50%, got "${bad}"`,
        ),
      );
  });

  test("reads --retries as typed, 0 included, and refuses what is not a whole number from 0", () => {
    assert.deepEqual(parseRunnerFlags(["--retries", "2"]), { retries: "2" });
    assert.deepEqual(parseRunnerFlags(["--retries", "0"]), { retries: "0" });
    for (const bad of ["-1", "abc", "1.5", ""])
      assert.throws(
        () => parseRunnerFlags([`--retries=${bad}`]),
        new RegExp(`--retries must be a whole number from 0, got "${bad}"`),
      );
  });

  test("reads --no-quarantine as quarantine: false", () => {
    assert.deepEqual(parseRunnerFlags(["--no-quarantine"]), {
      quarantine: false,
    });
    assert.deepEqual(parseRunnerFlags([]), {});
  });

  test("rejects a port that is not a port number", () => {
    assert.throws(() => parseRunnerFlags(["--port", "0"]), /--port/);
    assert.throws(() => parseRunnerFlags(["--port", "abc"]), /--port/);
  });

  test("the run overrides parser accepts the runner flags", () => {
    assert.deepEqual(
      parseRunOverrides(["--headless", "--env", "dev", "--grep", "x"], {}),
      { environment: "dev" },
    );
  });
});

describe("--headless and --no-headless", () => {
  test("say which, and leave it unset when neither is given", () => {
    assert.deepEqual(parseRunnerFlags(["--headless"]), { headless: true });
    assert.deepEqual(parseRunnerFlags(["--no-headless"]), { headless: false });
    assert.deepEqual(parseRunnerFlags([]), {});
  });
});

describe("flow flags", () => {
  test("reads the subcommand, flows, --all and --allow-unsupported", () => {
    const { values, positionals } = parseCommandLine([
      "run",
      "checkout",
      "other.flow.json",
      "--all",
      "--allow-unsupported",
      "--no-headless",
    ]);
    assert.deepEqual(positionals, ["run", "checkout", "other.flow.json"]);
    assert.equal(values.all, true);
    assert.equal(values["allow-unsupported"], true);
    assert.equal(values.headless, false);
  });

  test("an unknown flag is still an error", () => {
    assert.throws(() => parseCommandLine(["run", "--allow-unsupportd"]));
  });
});

describe("parseRunnerFlags --shard", () => {
  test("reads current/total", () => {
    assert.deepEqual(parseRunnerFlags(["--shard=2/4"]), {
      shard: { current: 2, total: 4 },
    });
    assert.deepEqual(parseRunnerFlags(["--shard", "1/1"]), {
      shard: { current: 1, total: 1 },
    });
  });

  test("refuses what is not current/total with 1 <= current <= total", () => {
    for (const bad of ["0/3", "4/3", "x", "2", "1/0", ""])
      assert.throws(
        () => parseRunnerFlags([`--shard=${bad}`]),
        new RegExp(
          `^Error: --shard: expected current/total with 1 <= current <= total, got "${bad}"$`,
        ),
      );
  });
});
