import type { Problem } from "../registry/problems.ts";

/**
 * How a run is observed. `play` posts a snapshot after every slice for the UI; `skip` and `grade` post
 * only progress and the result. The engine runs all three the same way; grading is `skip` over K seeds,
 * one session per seed (PLAN 3.1).
 */
export type RunMode = "play" | "skip" | "grade";

/** Messages a session accepts. `Spec` and `Edit` are the lab runtime's types; the engine treats them as opaque. */
export type ToEngine<Spec, Edit> =
  | { readonly type: "init"; readonly spec: Spec; readonly seed: number }
  | { readonly type: "edit"; readonly changes: readonly Edit[] }
  | { readonly type: "run"; readonly mode: RunMode }
  | { readonly type: "cancel" };

/** What the model of a run (built by the lab runtime) must offer the session. */
export interface RunModel<Snapshot, Result> {
  readonly kernel: import("./kernel.ts").Kernel;
  /** Simulated time at which the run is complete. */
  readonly endTime: number;
  snapshot(): Snapshot;
  result(): Result;
  /**
   * Called only when the run drained before `endTime`, so nothing can move any more: slots still held
   * or requests still waiting are stuck. Returns one line per finding (empty when the run ended clean).
   */
  leaks(): readonly string[];
}

/**
 * Builds the model of one run from the spec, the seed and every edit so far, or says why it cannot.
 * It must not throw for a user's mistake: those are problems.
 */
export type ModelFactory<Spec, Edit, Snapshot, Result> = (
  spec: Spec,
  seed: number,
  edits: readonly Edit[],
) => RunModel<Snapshot, Result> | { readonly problems: readonly Problem[] };

/** Messages a session posts. Every request is answered by `ready`, `result`, `cancelled` or `error`. */
export type FromEngine<Snapshot, Result> =
  /** After `init` or `edit`: the model exists and has not run; `snapshot` is its state at time 0. */
  | { readonly type: "ready"; readonly snapshot: Snapshot }
  | {
      readonly type: "progress";
      readonly t: number;
      readonly endTime: number;
      readonly events: number;
    }
  | { readonly type: "snapshot"; readonly t: number; readonly snapshot: Snapshot }
  | {
      readonly type: "result";
      readonly mode: RunMode;
      /** `budget_exceeded`: the event budget ran out first; `result` is then absent and must not be graded. */
      readonly status: "done" | "budget_exceeded";
      readonly t: number;
      readonly events: number;
      readonly logHash: string;
      readonly result?: Result;
    }
  | { readonly type: "cancelled" }
  | {
      readonly type: "error";
      /** `spec`: the user's input is wrong, see `problems`. `state`: message sent at the wrong time. `failed`: an engine or component bug; `message` is for developers. */
      readonly kind: "spec" | "state" | "failed";
      readonly problems?: readonly Problem[];
      readonly message?: string;
    };
