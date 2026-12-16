import {
  type AnyNodeDefinition,
  type ExpressionContext,
  type FlowFacts,
  type FlowFile,
} from "../core/index.js";
import logger from "../../logger/index.js";
import type { RunEvent } from "../../runner/reporter.js";
import type { OutputsById } from "./branch-context.js";
import type { FlowEvent, FlowSummary, NodeTest } from "./events.js";
import { STEP_NODES } from "../steps/catalog.js";
import { HANDLERS, type Handler, type HandlerRun } from "./handlers/index.js";
import {
  assertRunnable,
  defaultSleep,
  definitionOf,
  ShapeError,
  shapeError,
} from "./prepare-flow.js";
import { FlowWalker } from "./walker.js";
import type { SupportedBrowser } from "../../types/browser.js";

export interface RunFlowOptions {
  flow: FlowFile;
  /** The tests of each Test and Group node, by node id */
  nodeTests: Record<string, NodeTest[]>;
  /** The browser of this walk: a flow runs once per browser, `runFlow` walks it once */
  browser: SupportedBrowser;
  /**
   * The browsers each Test and Group node runs in. A listed node whose list lacks `browser` is skipped with the
   * note `not run in <browser>`; a node not listed runs
   */
  nodeBrowsers?: Record<string, SupportedBrowser[]>;
  environment: {
    name: string;
    variables: Record<string, string | number | boolean>;
  };
  /**
   * The project's tests' inputs and outputs and its groups' tests: with them, each Test and Group node's inputs are
   * wired (`wiringAt`) and sent to its tests, and expressions can read a Test node's outputs. Without them no input
   * is sent
   */
  facts?: FlowFacts;
  /**
   * Test and Group nodes that must not start, by node id, each with its message: such a node runs no test and
   * fails at once with the message as its `error` and a `durationMs` of 0, so `onFailure` applies as for any failed
   * node. A node skipped in this browser stays skipped. Ids of no such node are ignored
   */
  notStarted?: Record<string, string>;
  /** @default "manual" */
  trigger?: "manual";
  /** @default now */
  startedAt?: string;
  signal?: AbortSignal;
  onEvent?: (event: FlowEvent) => void;
  runTests: (input: {
    /** The node the tests are for: a node runs at most once in a run */
    nodeId: string;
    tests: NodeTest[];
    onEvent: (e: RunEvent) => void;
    signal: AbortSignal;
    /** The run's browser */
    browser: SupportedBrowser;
    /** Values for the tests' inputs; absent when the node sends none */
    inputs?: Record<string, string>;
  }) => Promise<"passed" | "failed" | "cancelled">;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /**
   * What a node of a kind with no handler does:
   *  - `"fail"` (default): the run does not start (an error is thrown)
   *  - `"skip"`: the node is skipped with the note "Not supported yet"
   */
  unsupported?: "fail" | "skip";
  /** The handlers by kind. @default HANDLERS */
  handlers?: Readonly<Record<string, Handler>>;
  /** Definitions of kinds core doesn't have. @default the built-in steps */
  nodes?: readonly AnyNodeDefinition[];
}

/**
 * Runs a flow once, in `browser` (`runFlowInProject` runs it once per browser): sets up what its nodes share
 * (expression context, handler access to the tests), walks it from Start (see `FlowWalker`) and reports how it
 * ended. Every event carries `browser`. A flow whose shape can't run ends with an `error`; a flow with a kind that
 * has no handler throws before it starts, unless `unsupported` is `"skip"`.
 */
export async function runFlow(options: RunFlowOptions): Promise<FlowSummary> {
  const { flow, browser, onEvent = () => {} } = options;
  const signal = options.signal ?? new AbortController().signal;
  const handlers = options.handlers ?? HANDLERS;
  const nodes = options.nodes ?? STEP_NODES;

  if ((options.unsupported ?? "fail") === "fail")
    assertRunnable(flow, nodes, handlers);

  const context: ExpressionContext = {
    env: { ...options.environment.variables },
    vars: {},
    nodes: {},
    run: {
      environment: options.environment.name,
      trigger: options.trigger ?? "manual",
      startedAt: options.startedAt ?? new Date().toISOString(),
    },
  };
  const handlerRunFor = (
    context: ExpressionContext,
    outputsById: OutputsById,
    signal: AbortSignal,
  ): HandlerRun => ({
    flow,
    environment: options.environment,
    context,
    outputsById,
    ...(options.facts && { facts: options.facts }),
    nodeTests: options.nodeTests,
    ...(options.notStarted && { notStarted: options.notStarted }),
    browser,
    ...(options.nodeBrowsers && { nodeBrowsers: options.nodeBrowsers }),
    signal,
    sleep: options.sleep ?? defaultSleep,
    runTests: (nodeId, tests, onTestEvent, inputs) =>
      options.runTests({
        nodeId,
        tests,
        onEvent: onTestEvent,
        signal,
        browser,
        ...(inputs && { inputs }),
      }),
    onTestEvent: (nodeId, event) =>
      onEvent({ type: "test", browser, nodeId, event }),
    nodes,
    log: (nodeId, level, text) => logger[level](`[${nodeId}] ${text}`),
  });
  const walker = new FlowWalker({
    flow,
    signal,
    handlers,
    nodes,
    handlerRunFor,
    context,
    outputsById: {},
    onEvent: (event) => onEvent({ ...event, browser }),
  });

  onEvent({
    type: "flow-start",
    browser,
    environment: options.environment.name,
  });
  let error: string | undefined;
  const start = flow.nodes.find(
    (n) => definitionOf(nodes, n.kind)?.shape === "start",
  );
  try {
    if (!start) throw shapeError("it has no Start.");
    await walker.walk(start.id);
  } catch (e) {
    if (!(e instanceof ShapeError)) throw e;
    error = e.message;
  }
  const results = walker.results;
  for (const node of flow.nodes)
    if (!results[node.id]) results[node.id] = { status: "not-run" };
  const status: FlowSummary["status"] =
    walker.stopped === "cancelled"
      ? "cancelled"
      : error || Object.values(results).some((r) => r.status === "failed")
        ? "failed"
        : "passed";
  const summary: FlowSummary = {
    status,
    nodes: results,
    vars: context.vars,
    ...(error ? { error } : {}),
  };
  onEvent({ type: "flow-end", browser, summary });
  return summary;
}
