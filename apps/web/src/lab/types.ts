/** The lab's editable values, by `node.param`. */
export type Edits = Readonly<Record<string, number>>;

/** Display bins for the charts, in simulated seconds. */
export const BIN_S = 5;

/** One target of the lab spec, measured on one seed. */
export interface TargetValue {
  id: string;
  value: number;
  pass: boolean;
}

export interface SeedResult {
  seed: number;
  targets: TargetValue[];
  pass: boolean;
}

/** Everything the replay needs from one seed, per 1 s bucket unless named otherwise. */
export interface PlaySeries {
  seconds: number;
  /** Requests per second on each edge of the topology, keyed `from->to`. */
  edges: Record<string, number[]>;
  /** Per node with slots: mean busy slots and mean queue per bucket; slots is the node's capacity. */
  nodes: Record<string, { slots: number; busy: number[]; queue: number[] }>;
  /** Client view per bucket: finished ok and failed. */
  ok: number[];
  failed: number[];
  /** Chart bins of BIN_S seconds: db utilization (0-1), client p99 (ms), client error rate (0-1). */
  bins: { util: number[]; p99: number[]; error: number[] };
}

export interface RunResult {
  edits: Edits;
  play: PlaySeries;
  seeds: SeedResult[];
  /** Seeds where every target held. */
  passed: number;
}
