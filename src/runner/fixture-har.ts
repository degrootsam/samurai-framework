import { readFile } from "node:fs/promises";
import path from "node:path";
import type Page from "../browser/page.js";
import { harAnswers, parseHar } from "../network/har.js";
import { countHarRequest, summarizeFixture } from "./fixture-check-sink.js";
import type { FixtureFile } from "./fixture-files.js";
import type { HarReplay } from "./fixture-network.js";

/** The HAR file of a fixture, read; throws `<name>.fixture.json: options.har: ...` when it is missing or not a HAR file */
async function readHar(fixture: FixtureFile, har: string): Promise<string> {
  const fail = (problem: string): never => {
    throw new Error(`${path.basename(fixture.file)}: options.har: ${problem}`);
  };
  try {
    return await readFile(
      path.resolve(path.dirname(fixture.file), har),
      "utf8",
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR")
      return fail(`${har} isn't in the project`);
    return fail(`${har} can't be read (${(error as Error).message})`);
  }
}

/**
 * Answers every request of `page` from the fixture's HAR file: a request the file has (same method and URL) gets the
 * file's status, headers and body; one it does not have is aborted or sent on, as `notFound` says
 * @param page The test's page
 * @param fixture The fixture file, for the HAR file's folder and the errors
 * @param replay The HAR file and what a request that is not in it gets
 */
export async function replayHar(
  page: Page,
  fixture: FixtureFile,
  { har, notFound }: HarReplay,
): Promise<void> {
  const entries = parseHar(await readHar(fixture, har));
  if (!entries)
    throw new Error(
      `${path.basename(fixture.file)}: options.har: ${har} isn't a HAR file`,
    );
  const answerFor = harAnswers(entries);
  await page.route("**", async (route) => {
    const request = route.request();
    const answer = answerFor(request.method, request.url);
    if (!answer) {
      const blocked = notFound === "abort";
      countHarRequest(request, { fromFile: false, blocked });
      return blocked ? route.abort() : route.fallback();
    }
    countHarRequest(request, { fromFile: true, status: answer.status });
    return route.fulfill({
      status: answer.status,
      headers: answer.headers,
      ...(answer.contentType !== undefined && {
        contentType: answer.contentType,
      }),
      body: answer.body,
    });
  });
  summarizeFixture(
    `${entries.length} ${entries.length === 1 ? "request" : "requests"} in the file`,
  );
}
