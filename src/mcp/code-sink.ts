import type { ToolSink } from "../agent/tools/context.js";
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
  private readonly normaliser: Normaliser;

  constructor(baseURL: string | undefined) {
    this.normaliser = new Normaliser({
      at: 0,
      ...(baseURL !== undefined && { baseURL }),
    });
  }

  public observe(observation: Observation): RecorderEvent[] {
    return this.normaliser.observe(observation, Date.now());
  }

  /** Nothing was written, so there is nothing to take back */
  public undo(): number {
    return 0;
  }
}
