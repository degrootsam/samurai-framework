import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "node:test";
import {
  chromeCapabilities,
  chromeEnvOptions,
  chromeFlags,
  chromeUsingProfile,
  ChromeProfileInUseError,
  launchChrome,
} from "./chrome-launch.js";

const launch = {
  executablePath: "/opt/chrome",
  driverPath: "/opt/chromedriver",
  profileDir: "/tmp/profile",
  headless: true,
  commandTimeout: undefined,
};

describe("chromeFlags", () => {
  it("uses the project profile and runs headless when asked", () => {
    const flags = chromeFlags(launch);
    assert.ok(flags.includes("--user-data-dir=/tmp/profile"));
    assert.ok(flags.includes("--headless=new"));
    assert.ok(
      !chromeFlags({ ...launch, headless: false }).includes("--headless=new"),
    );
  });

  it("passes --no-sandbox, unless the sandbox is asked for", () => {
    assert.ok(chromeFlags(launch).includes("--no-sandbox"));
    assert.ok(
      chromeFlags({ ...launch, sandbox: false }).includes("--no-sandbox"),
    );
    assert.ok(
      !chromeFlags({ ...launch, sandbox: true }).includes("--no-sandbox"),
    );
  });

  it("hides scrollbars when headless, so the viewport is the size asked for, and keeps them when headed", () => {
    assert.ok(chromeFlags(launch).includes("--hide-scrollbars"));
    assert.ok(
      !chromeFlags({ ...launch, headless: false }).includes(
        "--hide-scrollbars",
      ),
    );
  });
});

describe("the Chrome proxy (SAMURAI_CHROME_PROXY)", () => {
  it("passes no proxy flag unless one is given", () => {
    assert.ok(
      !chromeFlags(launch).some((flag) => flag.startsWith("--proxy-server")),
    );
  });

  it("sends Chrome's traffic through the proxy it is given", () => {
    const flags = chromeFlags({ ...launch, proxy: "http://127.0.0.1:41237" });
    assert.ok(flags.includes("--proxy-server=http://127.0.0.1:41237"));
    // Chrome skips the proxy for localhost unless told not to: the proxy decides about loopback too
    assert.ok(flags.includes("--proxy-bypass-list=<-loopback>"));
    assert.ok(
      chromeCapabilities({
        ...launch,
        proxy: "http://127.0.0.1:41237",
      }).capabilities.alwaysMatch["goog:chromeOptions"].args.includes(
        "--proxy-server=http://127.0.0.1:41237",
      ),
    );
  });

  it("reads the proxy and the sandbox from the environment", () => {
    assert.deepEqual(chromeEnvOptions({}), {
      sandbox: false,
      proxy: undefined,
    });
    assert.deepEqual(
      chromeEnvOptions({
        SAMURAI_CHROME_PROXY: " http://127.0.0.1:41237 ",
        SAMURAI_CHROME_SANDBOX: "1",
      }),
      { sandbox: true, proxy: "http://127.0.0.1:41237" },
    );
    assert.equal(
      chromeEnvOptions({ SAMURAI_CHROME_PROXY: "  " }).proxy,
      undefined,
    );
  });
});

describe("chromeCapabilities", () => {
  it("asks chromedriver for a BiDi socket and leaves dialogs to the framework", () => {
    const { alwaysMatch } = chromeCapabilities(launch).capabilities;
    assert.equal(alwaysMatch.webSocketUrl, true);
    assert.deepEqual(alwaysMatch.unhandledPromptBehavior, {
      default: "ignore",
    });
    assert.equal(alwaysMatch["goog:chromeOptions"].binary, "/opt/chrome");
  });

  it("starts the permissions use.permissions names at ask, as Firefox does, instead of chromedriver's allowed geolocation", () => {
    const { prefs } =
      chromeCapabilities(launch).capabilities.alwaysMatch["goog:chromeOptions"];
    assert.deepEqual(prefs, {
      "profile.default_content_setting_values.geolocation": 3,
      "profile.default_content_setting_values.notifications": 3,
      "profile.default_content_setting_values.media_stream_camera": 3,
      "profile.default_content_setting_values.media_stream_mic": 3,
      "profile.default_content_setting_values.clipboard": 3,
    });
  });
});

describe("chromeUsingProfile", () => {
  let dir: string;
  beforeEach(
    () => (dir = mkdtempSync(path.join(tmpdir(), "samurai-chrome-profile-"))),
  );
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const lock = (target: string) =>
    symlinkSync(target, path.join(dir, "SingletonLock"));

  it("finds the Chrome that holds the profile", () => {
    lock("myhost-4242");
    assert.equal(
      chromeUsingProfile(dir, "myhost", () => true),
      4242,
    );
  });

  it("ignores a profile without a lock, a lock of a process that is gone, another computer's lock and a lock it cannot read", () => {
    assert.equal(
      chromeUsingProfile(dir, "myhost", () => true),
      undefined,
      "no lock",
    );
    lock("myhost-4242");
    assert.equal(
      chromeUsingProfile(dir, "myhost", () => false),
      undefined,
      "process gone",
    );
    assert.equal(
      chromeUsingProfile(dir, "otherhost", () => true),
      undefined,
      "another computer",
    );
    rmSync(path.join(dir, "SingletonLock"));
    lock("garbage");
    assert.equal(
      chromeUsingProfile(dir, "myhost", () => true),
      undefined,
      "unreadable",
    );
  });

  it("launchChrome refuses a profile in use at once, naming the process", async () => {
    lock(`${(await import("node:os")).hostname()}-${process.pid}`);
    await assert.rejects(
      launchChrome({
        executablePath: "/nope",
        driverPath: "/nope",
        profileDir: dir,
        headless: true,
        commandTimeout: undefined,
      }),
      (err: unknown) => {
        assert.ok(err instanceof ChromeProfileInUseError);
        assert.equal(err.pid, process.pid);
        assert.match(
          err.message,
          /already running on the profile .* \(process \d+\)/,
        );
        return true;
      },
    );
  });
  it("launchChrome says what chromedriver wrote when it exits before it is ready", async () => {
    const driver = path.join(dir, "fake-chromedriver.sh");
    writeFileSync(driver, "#!/bin/sh\necho 'bind() failed' >&2\nexit 1\n");
    chmodSync(driver, 0o755);
    await assert.rejects(
      launchChrome({
        executablePath: "/nope",
        driverPath: driver,
        profileDir: path.join(dir, "profile"),
        headless: true,
        commandTimeout: undefined,
      }),
      /chromedriver exited with code 1 before it was ready\. Its last output:\nbind\(\) failed/,
    );
  });
  it("launchChrome starts chromedriver again when its port turns out to be taken, a few times", async () => {
    const driver = path.join(dir, "busy-chromedriver.sh");
    const starts = path.join(dir, "starts");
    writeFileSync(
      driver,
      `#!/bin/sh\necho start >> "${starts}"\necho 'bind() failed: Address already in use (98)' >&2\nexit 1\n`,
    );
    chmodSync(driver, 0o755);
    await assert.rejects(
      launchChrome({
        executablePath: "/nope",
        driverPath: driver,
        profileDir: path.join(dir, "profile"),
        headless: true,
        commandTimeout: undefined,
      }),
      /Address already in use/,
    );
    assert.equal(readFileSync(starts, "utf8"), "start\n".repeat(3));
  });
});
