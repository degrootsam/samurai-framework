import type { Browser } from "../browser/browser.js";
import type { FileChooser } from "../browser/file-chooser.js";
import type Page from "../browser/page.js";
import type { AgentEvent, PersonInput } from "./types.js";

/** What the person's driving hands to the run */
export interface DrivingSink {
  emit(event: AgentEvent): void;
  /** The page the person sees changed: the live view follows it */
  follow(page: Page): void;
}

/** Performs one input on `page`. Keys the page's keyboard does not know (`Dead`, `Process`, `CapsLock`) are left out */
export async function performInput(
  page: Page,
  input: PersonInput,
): Promise<void> {
  switch (input.type) {
    case "pointer":
      await page.mouse.move(input.x, input.y);
      if (input.action === "down")
        await page.mouse.down({ button: input.button ?? "left" });
      if (input.action === "up")
        await page.mouse.up({ button: input.button ?? "left" });
      return;
    case "wheel":
      await page.mouse.move(input.x, input.y);
      await page.mouse.wheel(input.deltaX, input.deltaY);
      return;
    case "key": {
      // `KeyboardEvent.key` calls the space bar " ", which a chord cannot hold
      const key = input.key === " " ? "Space" : input.key;
      const press =
        input.action === "down" ? page.keyboard.down : page.keyboard.up;
      await press.call(page.keyboard, key).catch((error: unknown) => {
        if (!/unknown key/.test(String(error))) throw error;
      });
      return;
    }
    case "text":
      await page.keyboard.insertText(input.text);
  }
}

/**
 * The person driving the agent's browser through the streamed page: their input goes to the page they see, which
 * follows the newest tab or pop-up the pages open (and goes back when it closes). A file chooser and an HTTP
 * sign-in are told as events, since a streamed page cannot show them. Everything here fails quietly.
 */
export class PersonDriving {
  private tabs: Page[] = [];
  private driving = false;
  private queue: Promise<void> = Promise.resolve();
  private chooser: FileChooser | undefined;
  private stopWatching: (() => Promise<void>) | undefined;

  constructor(
    private readonly base: Page,
    private readonly browser: Browser,
    private readonly sink: DrivingSink,
  ) {}

  /** The page the person sees: the newest open tab they caused, else the agent's page */
  public get page(): Page {
    this.tabs = this.tabs.filter((tab) => !tab.closed);
    return this.tabs[this.tabs.length - 1] ?? this.base;
  }

  private readonly onChooser = (chooser: FileChooser) => {
    if (!this.driving) return;
    this.chooser = chooser;
    this.sink.emit({
      type: "file-chooser",
      multiple: chooser.isMultiple(),
      at: Date.now(),
    });
  };

  public async begin(): Promise<void> {
    this.driving = true;
    this.base.on("filechooser", this.onChooser);
    this.stopWatching = await this.browser
      .watchTabs({
        opened: (page) => {
          if (!this.driving) return;
          page.on("filechooser", this.onChooser);
          this.tabs.push(page);
          this.sink.follow(page);
        },
        closed: (context) => {
          const before = this.page;
          this.tabs = this.tabs.filter((tab) => tab.contextId !== context);
          if (this.page !== before) this.sink.follow(this.page);
        },
        signIn: () =>
          this.sink.emit({ type: "outside", kind: "sign-in", at: Date.now() }),
      })
      .catch(() => undefined);
  }

  public async end(): Promise<void> {
    this.driving = false;
    this.chooser = undefined;
    await this.stopWatching?.();
    this.stopWatching = undefined;
    for (const page of [this.base, ...this.tabs])
      page.off("filechooser", this.onChooser);
    const followed = this.tabs.length > 0;
    this.tabs = [];
    // The agent goes on in its own page; the tabs the person opened stay open
    if (followed) this.sink.follow(this.base);
    await this.queue;
  }

  public input(input: PersonInput): Promise<void> {
    if (!this.driving) return Promise.resolve();
    const run = this.queue.then(() =>
      this.driving ? performInput(this.page, input) : undefined,
    );
    this.queue = run.catch(() => undefined);
    return this.queue;
  }

  public chooseFiles(files: string[]): Promise<void> {
    const chooser = this.chooser;
    this.chooser = undefined;
    if (!chooser || !this.driving || files.length === 0)
      return Promise.resolve();
    return chooser.setFiles(files).catch(() => undefined);
  }
}
