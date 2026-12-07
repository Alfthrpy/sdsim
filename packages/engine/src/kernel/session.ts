import { SimInvariantError } from "./errors.ts";
import type { FromEngine, ModelFactory, RunMode, RunModel, ToEngine } from "./protocol.ts";

/** The budget of PLAN 9.4: a run that needs more events than this stops with `budget_exceeded`. */
export const DEFAULT_EVENT_BUDGET = 5_000_000;
/** Events per slice. A slice is the unit between two chances for the host to deliver `cancel`. */
export const DEFAULT_SLICE_EVENTS = 50_000;

const RUN_MODES: readonly RunMode[] = ["play", "skip", "grade"];

export interface SessionOptions {
  readonly eventBudget?: number;
  readonly sliceEvents?: number;
}

interface Active<Snapshot, Result> {
  readonly mode: RunMode;
  readonly model: RunModel<Snapshot, Result>;
}

/**
 * One run controller: the state machine behind the Worker protocol (PLAN 3.1)
 * `init(spec, seed)` -> `edit(changes)` -> `run(mode)` -> `result`.
 *
 * It owns no thread and no clock. The host (the Worker entry, a test, the CLI) delivers messages with
 * `handle` and drives a started run with `step`, one slice at a time, so that it can look at its inbox
 * (`cancel`) between slices and pace `play` itself:
 *
 *     session.handle({ type: "run", mode: "skip" });
 *     while (session.step()) await yieldToEventLoop();
 *
 * Replay identity is (spec, seed, edit list): the model is rebuilt from those, so an edit restarts the run
 * from time 0 and running twice gives the same event-log hash.
 */
export class RunSession<Spec, Edit, Snapshot, Result> {
  readonly #factory: ModelFactory<Spec, Edit, Snapshot, Result>;
  readonly #post: (message: FromEngine<Snapshot, Result>) => void;
  readonly #eventBudget: number;
  readonly #sliceEvents: number;
  #spec: Spec | undefined;
  #hasSpec = false;
  #seed = 0;
  #edits: Edit[] = [];
  #model: RunModel<Snapshot, Result> | undefined;
  #fresh = false; // the model has not run yet
  #active: Active<Snapshot, Result> | undefined;

  constructor(
    factory: ModelFactory<Spec, Edit, Snapshot, Result>,
    post: (message: FromEngine<Snapshot, Result>) => void,
    options: SessionOptions = {},
  ) {
    const eventBudget = options.eventBudget ?? DEFAULT_EVENT_BUDGET;
    const sliceEvents = options.sliceEvents ?? DEFAULT_SLICE_EVENTS;
    if (!Number.isInteger(eventBudget) || eventBudget < 1) {
      throw new RangeError(`eventBudget must be an integer >= 1, got ${eventBudget}`);
    }
    if (!Number.isInteger(sliceEvents) || sliceEvents < 1) {
      throw new RangeError(`sliceEvents must be an integer >= 1, got ${sliceEvents}`);
    }
    this.#factory = factory;
    this.#post = post;
    this.#eventBudget = eventBudget;
    this.#sliceEvents = sliceEvents;
  }

  /** True while a run is started and not finished: the host should keep calling `step`. */
  get running(): boolean {
    return this.#active !== undefined;
  }

  handle(message: ToEngine<Spec, Edit>): void {
    // Messages cross a Worker boundary, so their shape is checked here and never trusted (PLAN 9.5).
    const loose = message as unknown as Record<string, unknown> | null;
    if (typeof loose !== "object" || loose === null || typeof loose["type"] !== "string") {
      return this.#state("a message must be an object with a string type");
    }
    if (loose["type"] === "edit" && !Array.isArray(loose["changes"])) {
      return this.#state("edit needs a list of changes");
    }
    if (loose["type"] === "run" && !RUN_MODES.includes(loose["mode"] as RunMode)) {
      return this.#state("run needs a mode: play, skip or grade");
    }
    switch (message.type) {
      case "init":
        // Starting over abandons a run in progress; its request is answered with `cancelled`.
        if (this.#active !== undefined) this.#post({ type: "cancelled" });
        this.#active = undefined;
        this.#spec = message.spec;
        this.#hasSpec = true;
        this.#seed = message.seed;
        this.#edits = [];
        this.#build(this.#edits, false, true);
        return;
      case "edit":
        if (!this.#hasSpec) return this.#state("edit before init");
        if (this.#active !== undefined)
          return this.#state("edit while a run is in progress: cancel first");
        this.#build([...this.#edits, ...message.changes], true, true);
        return;
      case "run":
        this.#start(message.mode);
        return;
      case "cancel":
        this.#active = undefined;
        this.#post({ type: "cancelled" });
        return;
      default:
        this.#post({
          type: "error",
          kind: "state",
          message: `unknown message type: ${String((message as { type?: unknown }).type)}`,
        });
    }
  }

  /**
   * Run one slice of the started run. Returns true if the run goes on, false when it ended (with a
   * `result` or `error` already posted) or when no run is started.
   */
  step(): boolean {
    const active = this.#active;
    if (active === undefined) return false;
    const { mode, model } = active;
    const { kernel } = model;
    try {
      // A kernel that already ran past the budget (a factory that pre-ran it) has nothing left.
      const left = Math.max(0, this.#eventBudget - kernel.eventsProcessed);
      const status = kernel.run({
        untilTime: model.endTime,
        maxEvents: Math.min(this.#sliceEvents, left),
      });
      if (status === "drained") {
        const leaks = model.leaks();
        if (leaks.length > 0)
          throw new SimInvariantError(`run ended with stuck work: ${leaks.join("; ")}`);
      }
      if (status === "budget" && kernel.eventsProcessed < this.#eventBudget) {
        this.#post({
          type: "progress",
          t: kernel.now,
          endTime: model.endTime,
          events: kernel.eventsProcessed,
        });
        if (mode === "play") {
          this.#post({ type: "snapshot", t: kernel.now, snapshot: model.snapshot() });
        }
        return true;
      }
      this.#active = undefined;
      this.#fresh = false;
      const exceeded = status === "budget";
      this.#post({
        type: "result",
        mode,
        status: exceeded ? "budget_exceeded" : "done",
        t: kernel.now,
        events: kernel.eventsProcessed,
        logHash: kernel.logHash,
        ...(exceeded ? {} : { result: model.result() }),
      });
      return false;
    } catch (error) {
      this.#active = undefined;
      this.#fresh = false;
      this.#post({
        type: "error",
        kind: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  /** Run to the end without yielding: for tests, the CLI and lab CI. Returns after the last message. */
  runToEnd(mode: RunMode): void {
    this.handle({ type: "run", mode });
    while (this.step()) {
      /* slices until a result or error */
    }
  }

  #state(message: string): void {
    this.#post({ type: "error", kind: "state", message });
  }

  /**
   * Build the model for `edits`. A model the factory rejects (or fails to build) posts `error` and, when
   * `keepOnReject`, leaves the previous edits and model alone. Returns whether a model is now in place.
   */
  #build(edits: readonly Edit[], keepOnReject: boolean, announce: boolean): boolean {
    let built: ReturnType<ModelFactory<Spec, Edit, Snapshot, Result>>;
    try {
      built = this.#factory(this.#spec as Spec, this.#seed, edits);
    } catch (error) {
      if (!keepOnReject) this.#model = undefined;
      this.#post({
        type: "error",
        kind: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
      return keepOnReject && this.#model !== undefined;
    }
    if ("problems" in built) {
      if (!keepOnReject) this.#model = undefined;
      this.#post({ type: "error", kind: "spec", problems: built.problems });
      return keepOnReject && this.#model !== undefined;
    }
    this.#edits = [...edits];
    this.#model = built;
    this.#fresh = true;
    if (announce) this.#post({ type: "ready", snapshot: built.snapshot() });
    return true;
  }

  #start(mode: RunMode): void {
    if (!this.#hasSpec) return this.#state("run before init");
    if (this.#active !== undefined) return this.#state("a run is already in progress");
    // A model that already ran (or was cancelled) is rebuilt: replay from time 0, same seed, same edits.
    if (this.#model === undefined || !this.#fresh) {
      if (!this.#build(this.#edits, false, false)) return;
    }
    const model = this.#model as RunModel<Snapshot, Result>;
    this.#fresh = false;
    this.#active = { mode, model };
  }
}
