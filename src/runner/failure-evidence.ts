import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { takeDomSnapshot } from "../browser/dom-snapshot.js";
import type Page from "../browser/page.js";
import type Locator from "../locator/locator.js";
import { untracked } from "./step-lines.js";
import { readConfig } from "../config/config.js";
import {
  domSnapshotSettings,
  type DomSnapshotSettings,
} from "../config/dom-snapshot.js";
import { maskText } from "../config/mask.js";
import logger from "../logger/index.js";
import type { TestDomSnapshot, TestFailureEvidence } from "../types/test.js";

/** How long keeping the evidence may hold up the end of a failed test */
const LIMIT_MS = 3000;

/** Whether failed tests leave evidence behind: the environment says so, which the run's workers inherit */
const keepsEvidence = (): boolean =>
  ["1", "text"].includes(process.env.SAMURAI_FAILURE_EVIDENCE ?? "");

/** Writes a file of a failed test into the result folder and answers its path in there */
async function save(
  resultDir: string,
  testFolder: string,
  name: string,
  data: string | Buffer,
): Promise<string> {
  const relative = ["failures", ...testFolder.split("/"), name].join("/");
  const file = path.join(resultDir, ...relative.split("/"));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return relative;
}

async function capture(
  page: Page,
  resultDir: string,
  testFolder: string,
): Promise<TestFailureEvidence> {
  // Loaded only here: the page as text is the agent's, and a run that keeps no evidence never needs it
  const { Snapshotter } = await import("../agent/snapshot.js");
  const { text } = await new Snapshotter(page).take();
  const masked = maskText(text);
  const evidence: TestFailureEvidence = {
    page: await save(resultDir, testFolder, "page.txt", masked),
  };
  // No picture was asked for, or it would show a secret's value that is on the page in plain sight
  if (masked !== text || process.env.SAMURAI_FAILURE_EVIDENCE === "text")
    return evidence;
  try {
    evidence.screenshot = await save(
      resultDir,
      testFolder,
      "page.png",
      await page.screenshot({ type: "png" }),
    );
  } catch (err) {
    logger.debug("Could not take a picture of the failed test", { err });
  }
  return evidence;
}

/** What `work` answers, or undefined when it throws or takes longer than the limit */
export async function within<T>(
  work: Promise<T>,
  what: string,
): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(resolve, LIMIT_MS, undefined);
      }),
    ]);
  } catch (err) {
    logger.debug(`Could not keep ${what}`, { err });
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps what the page of a failed test looks like at this moment, as text and as a picture, in the result folder.
 * Never fails and never takes long: a page that does not answer leaves nothing.
 */
export async function captureFailure(
  page: Page | undefined,
  resultDir: string,
  testFolder: string,
): Promise<TestFailureEvidence | undefined> {
  if (!page || !keepsEvidence()) return undefined;
  return within(
    untracked(() => capture(page, resultDir, testFolder)),
    "the evidence of the failed test",
  );
}

/** What the run does about DOM snapshots: its config's `domSnapshot`; a config that cannot be read keeps the default */
export async function readDomSnapshotSettings(): Promise<DomSnapshotSettings> {
  try {
    return domSnapshotSettings(await readConfig("domSnapshot"));
  } catch (err) {
    logger.debug("Could not read the domSnapshot config, using the default", {
      err,
    });
    return domSnapshotSettings(undefined, {});
  }
}

async function captureDom(
  page: Page,
  settings: DomSnapshotSettings,
  resultDir: string,
  testFolder: string,
  target: Promise<Locator | undefined> | undefined,
): Promise<TestDomSnapshot> {
  const { html, viewport, scroll, ...marked } = await takeDomSnapshot(page, {
    mask: settings.mask,
    target: await target,
  });
  if (html === undefined)
    return { when: "failure", tooLarge: true, viewport, scroll };
  const zipped = await promisify(gzip)(html);
  return {
    when: "failure",
    path: await save(resultDir, testFolder, "page.html.gz", zipped),
    viewport,
    scroll,
    ...(marked.target && { target: marked.target }),
  };
}

/**
 * Keeps the page of a failed test as a DOM snapshot (static HTML, gzipped) in the result folder, unless the run
 * keeps none. Never fails and never takes long: a page that does not answer leaves nothing.
 */
export async function captureFailureDom(
  page: Page | undefined,
  settings: DomSnapshotSettings,
  resultDir: string,
  testFolder: string,
  target?: Promise<Locator | undefined>,
): Promise<TestDomSnapshot | undefined> {
  if (!page || settings.mode === "off") return undefined;
  return within(
    // Not a use of the page by the test: no step snapshot follows it
    untracked(() => captureDom(page, settings, resultDir, testFolder, target)),
    "a DOM snapshot of the failed test",
  );
}
