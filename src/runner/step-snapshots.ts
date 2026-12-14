import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { takeDomSnapshot } from "../browser/dom-snapshot.js";
import type Page from "../browser/page.js";
import type { DomSnapshotSettings } from "../config/dom-snapshot.js";
import logger from "../logger/index.js";
import type { TestDomSnapshot } from "../types/test.js";
import { within } from "./failure-evidence.js";

/** How a snapshot links a stylesheet the run stores once: `samurai-resource:<sha256>.css`, in `dom/resources/` */
const RESOURCE_SCHEME = "samurai-resource:";

/** The stylesheets already in a result folder's store, by folder: a run writes each one once */
const stored = new Map<string, Set<string>>();

/** Writes a file whole or not at all: workers may write the same stylesheet at once */
async function writeWhole(file: string, data: string | Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, data);
  await rename(temporary, file);
}

/** Writes a stylesheet into the result folder's store unless it is there */
async function storeResource(
  resultDir: string,
  name: string,
  css: string,
): Promise<void> {
  const known = stored.get(resultDir) ?? new Set<string>();
  stored.set(resultDir, known);
  if (known.has(name)) return;
  const file = path.join(resultDir, "dom", "resources", name);
  const there = await stat(file).then(
    () => true,
    () => false,
  );
  if (!there) await writeWhole(file, css);
  known.add(name);
}

const stepFile = (step: number) =>
  `step-${String(step).padStart(3, "0")}.html.gz`;

/**
 * The DOM snapshots a test takes after each of its steps (`domSnapshot: "retain-on-failure"` or `"each-step"`).
 * `each-step` writes each one at once; `retain-on-failure` holds them, with their stylesheets, until the test ends
 * and writes them only when it failed. A snapshot that cannot be taken in time is left out; nothing here fails a test.
 */
export class StepSnapshots {
  private readonly entries: TestDomSnapshot[] = [];
  /** Held until the test ends (`retain-on-failure`): the snapshot files and the stylesheets they link */
  private readonly held = new Map<string, Buffer>();
  private readonly heldStyles = new Map<string, string>();
  private readonly folder: string;

  constructor(
    private readonly settings: DomSnapshotSettings,
    private readonly resultDir: string,
    testFolder: string,
  ) {
    this.folder = ["dom", ...testFolder.split("/")].join("/");
  }

  private get holds(): boolean {
    return this.settings.mode === "retain-on-failure";
  }

  private async storeStyle(css: string): Promise<string> {
    const name = `${createHash("sha256").update(css).digest("hex")}.css`;
    if (this.holds) this.heldStyles.set(name, css);
    else await storeResource(this.resultDir, name, css);
    return `${RESOURCE_SCHEME}${name}`;
  }

  /** Keeps `entry` as the step's snapshot: a later one of the same step replaces it */
  private keep(entry: TestDomSnapshot): void {
    const at = this.entries.findIndex(({ step }) => step === entry.step);
    if (at >= 0) this.entries.splice(at, 1);
    this.entries.push(entry);
  }

  private async take(page: Page, step: number): Promise<void> {
    const { html, viewport, scroll } = await takeDomSnapshot(page, {
      mask: this.settings.mask,
      storeStyle: (css) => this.storeStyle(css),
    });
    if (html === undefined) {
      this.keep({
        when: "after",
        step,
        tooLarge: true,
        viewport,
        scroll,
      });
      return;
    }
    const relative = `${this.folder}/${stepFile(step)}`;
    const zipped = await promisify(gzip)(html);
    if (this.holds) this.held.set(relative, zipped);
    else
      await writeWhole(
        path.join(this.resultDir, ...relative.split("/")),
        zipped,
      );
    this.keep({
      when: "after",
      step,
      path: relative,
      viewport,
      scroll,
    });
  }

  /** Takes the snapshot of the page as a use of it at `step` left it; the step's last one is the one kept */
  public async after(page: Page | undefined, step: number): Promise<void> {
    if (!page) return;
    await within(this.take(page, step), "a step's DOM snapshot");
  }

  /**
   * The snapshots the test keeps, written now when they were held: none of a test that passed with
   * `retain-on-failure`, and none of the step it failed at
   */
  public async finish(
    failed: boolean,
    failedAt?: number,
  ): Promise<TestDomSnapshot[]> {
    // The failing step's page is the failure's snapshot: one taken during the step is not what it left
    const dropped = this.entries.find(({ step }) => step === failedAt);
    if (dropped) {
      this.entries.splice(this.entries.indexOf(dropped), 1);
      if (dropped.path) {
        this.held.delete(dropped.path);
        await rm(path.join(this.resultDir, ...dropped.path.split("/")), {
          force: true,
        });
      }
    }
    // What the failing step found: the page as the last step before it left it
    const before = [...this.entries]
      .reverse()
      .find(
        ({ step }) =>
          failedAt !== undefined && step !== undefined && step < failedAt,
      );
    if (before && failedAt !== undefined)
      this.entries.push({ ...before, when: "before", step: failedAt });
    if (!this.holds) return this.entries;
    if (!failed) return [];
    try {
      for (const [name, css] of this.heldStyles)
        await storeResource(this.resultDir, name, css);
      for (const [relative, data] of this.held)
        await writeWhole(
          path.join(this.resultDir, ...relative.split("/")),
          data,
        );
      return this.entries;
    } catch (err) {
      logger.debug("Could not keep the DOM snapshots of the steps", { err });
      await rm(path.join(this.resultDir, ...this.folder.split("/")), {
        recursive: true,
        force: true,
      }).catch(() => undefined);
      return [];
    }
  }
}
