import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type Page from "../browser/page.js";
import { maskText } from "../config/mask.js";
import logger from "../logger/index.js";
import type { TestFailureEvidence } from "../types/test.js";

/** How long keeping the evidence may hold up the end of a failed test */
const LIMIT_MS = 3000;

/** Whether failed tests leave evidence behind: the environment says so, which the run's workers inherit */
export const keepsEvidence = (): boolean =>
  ["1", "text"].includes(process.env.SAMURAI_FAILURE_EVIDENCE ?? "");

async function capture(
  page: Page,
  resultDir: string,
  testFolder: string,
): Promise<TestFailureEvidence> {
  const folder = ["failures", ...testFolder.split("/")].join("/");
  const save = async (name: string, data: string | Buffer) => {
    const relative = `${folder}/${name}`;
    const file = path.join(resultDir, ...relative.split("/"));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
    return relative;
  };
  // Loaded only here: the page as text is the agent's, and a run that keeps no evidence never needs it
  const { Snapshotter } = await import("../agent/snapshot.js");
  const { text } = await new Snapshotter(page).take();
  const masked = maskText(text);
  const evidence: TestFailureEvidence = {
    page: await save("page.txt", masked),
  };
  // No picture was asked for, or it would show a secret's value that is on the page in plain sight
  if (masked !== text || process.env.SAMURAI_FAILURE_EVIDENCE === "text")
    return evidence;
  try {
    evidence.screenshot = await save(
      "page.png",
      await page.screenshot({ type: "png" }),
    );
  } catch (err) {
    logger.debug("Could not take a picture of the failed test", { err });
  }
  return evidence;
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
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      capture(page, resultDir, testFolder),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(resolve, LIMIT_MS, undefined);
      }),
    ]);
  } catch (err) {
    logger.debug("Could not keep evidence of the failed test", { err });
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
