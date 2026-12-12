// Plain data shared by the page and the simulation Worker. Everything here crosses postMessage.

export type ParamValue = number | string | boolean;

export interface NodeSpec {
  readonly id: string;
  readonly type: string;
  readonly params?: Readonly<Record<string, ParamValue>>;
}

export interface Window {
  readonly from_s: number;
  readonly to_s: number;
}

export interface Target {
  readonly id: string;
  readonly metric: string;
  readonly node?: string;
  readonly window: Window;
  readonly aggregate: string;
  readonly op: "<=" | ">=" | "<" | ">";
  readonly value: number;
  readonly feedback_fail: string;
  readonly feedback_pass: string;
}

export interface StructuralRule {
  readonly id: string;
  readonly predicate: string;
  readonly args: Readonly<Record<string, ParamValue>>;
  readonly feedback_fail: string;
  readonly feedback_pass: string;
}

export interface AllowedEdit {
  readonly node: string;
  readonly param: string;
  readonly min: number;
  readonly max: number;
}

/** The part of a lab spec (contract `lab-spec.schema.json`) that the web app reads. */
export interface LabSpec {
  readonly id: string;
  readonly concept: string;
  readonly mode: string;
  readonly title: string;
  readonly goal: string;
  readonly topology: {
    readonly nodes: readonly NodeSpec[];
    readonly edges: ReadonlyArray<readonly [string, string]>;
  };
  readonly traffic: {
    readonly schedule: ReadonlyArray<{ readonly at_s: number; readonly rate: number }>;
    readonly read_share?: number;
    readonly keys?: number;
    readonly skew?: number;
  };
  readonly allowed_edits: readonly AllowedEdit[];
  readonly targets: readonly Target[];
  readonly structural_rules?: readonly StructuralRule[];
  readonly hints?: ReadonlyArray<{ readonly tier: number; readonly text: string }>;
  readonly debrief?: string;
}

export interface Edit {
  readonly node: string;
  readonly param: string;
  readonly value: number;
}

/** Per-second series of one node. NaN where the second holds nothing to measure. */
export interface NodeSeries {
  readonly utilization: number[];
  readonly errorRate: number[];
  readonly queue: number[];
}

/** One recorded run (one seed): what the replay, the charts and the check read. */
export interface Recording {
  readonly seed: number;
  readonly endTime: number;
  readonly events: number;
  readonly logHash: string;
  /** Honesty label of each component type in the topology. */
  readonly honesty: Readonly<Record<string, string>>;
  readonly nodes: Readonly<Record<string, NodeSeries>>;
  /** The clients' view, per second. */
  readonly logical: {
    readonly offeredRps: number[];
    readonly errorRate: number[];
    readonly p95ms: number[];
  };
  /** Hit ratio per second of every cache node. */
  readonly cacheHit: Readonly<Record<string, number[]>>;
  /** The value of every target over its window, in the target's own unit. */
  readonly targets: Readonly<Record<string, number>>;
}

export type ToWorker = {
  readonly type: "run";
  readonly id: number;
  readonly spec: LabSpec;
  readonly edits: readonly Edit[];
  readonly seeds: readonly number[];
};

export type FromWorker =
  | { readonly type: "seed"; readonly id: number; readonly recording: Recording }
  | { readonly type: "done"; readonly id: number }
  | {
      readonly type: "error";
      readonly id: number;
      readonly kind: string;
      readonly message: string;
    };
