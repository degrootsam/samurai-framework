import type { ToolSink } from "../agent/tools/context.js";
import { limitedTo } from "../agent/tools/step-browsers.js";
import type { SupportedBrowser } from "../types/browser.js";
import {
  Normaliser,
  type Observation,
  type RecorderEvent,
} from "../recorder/normalise.js";

/**
 * The run's record for a client that writes the spec itself: each call goes through the recorder's normaliser, so
 * the tool can say which statement it stands for, and nothing is written to a file
 */
export class CodeSink implements ToolSink {
  private normaliser: Normaliser;

  constructor(private readonly baseURL: string | undefined) {
    this.normaliser = this.fresh();
  }

  private fresh(): Normaliser {
    return new Normaliser({
      at: 0,
      ...(this.baseURL !== undefined && { baseURL: this.baseURL }),
    });
  }

  public observe(
    observation: Observation,
    browsers?: SupportedBrowser[],
  ): RecorderEvent[] {
    // A step for some browsers stands alone, as in `StepRecorder`
    if (browsers) this.normaliser = this.fresh();
    const events = limitedTo(
      this.normaliser.observe(observation, Date.now()),
      browsers,
    );
    if (browsers) this.normaliser = this.fresh();
    return events;
  }

  /** Nothing was written, so there is nothing to take back */
  public undo(): number {
    return 0;
  }
}
