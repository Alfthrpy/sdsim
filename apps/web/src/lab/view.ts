import type { PlaySeries } from "./types.ts";

/** Node states as the lab flow defines them (docs/design/lab-flow.md). The thresholds are illustrative. */
export type NodeState = "ok" | "strained" | "failing";

const at = (arr: number[] | undefined, i: number): number =>
  arr === undefined ? 0 : (arr[Math.max(0, Math.min(arr.length - 1, i))] ?? 0);

/** Mean of a per-second series over the `span` seconds up to second `t`. */
export function recent(arr: number[] | undefined, t: number, span = 5): number {
  const end = Math.floor(t);
  if (end < 0) return 0;
  const from = Math.max(0, end - span + 1);
  let sum = 0;
  for (let i = from; i <= end; i++) sum += at(arr, i);
  return sum / (end - from + 1);
}

export interface NodeView {
  slots: number;
  busy: number;
  util: number;
  queue: number;
  state: NodeState;
}

export function nodeView(series: PlaySeries, id: string, t: number): NodeView {
  const n = series.nodes[id];
  if (n === undefined) return { slots: 0, busy: 0, util: 0, queue: 0, state: "ok" };
  const busy = recent(n.busy, t, 3);
  const util = n.slots > 0 ? Math.min(1, busy / n.slots) : 0;
  const queue = recent(n.queue, t, 3);
  const before = recent(n.queue, t - 10, 3);
  const growing = queue >= 1 && queue > before + 0.5;
  // A queue counts as standing when every second of the last ten had at least one waiting on average.
  let standing = t >= 10;
  for (let i = Math.floor(t) - 9; i <= Math.floor(t) && standing; i++)
    standing = at(n.queue, i) >= 1;
  const state: NodeState =
    util >= 0.95 && growing ? "failing" : util >= 0.7 || standing ? "strained" : "ok";
  return { slots: n.slots, busy, util, queue, state };
}

export interface ClientView {
  rate: number;
  ok: number;
  failed: number;
  errorRate: number;
  state: NodeState;
}

export function clientView(series: PlaySeries, edge: string, t: number): ClientView {
  const rate = recent(series.edges[edge], t, 3);
  const ok = recent(series.ok, t, 5);
  const failed = recent(series.failed, t, 5);
  const errorRate = ok + failed > 0 ? failed / (ok + failed) : 0;
  const state: NodeState = errorRate >= 0.05 ? "failing" : errorRate >= 0.01 ? "strained" : "ok";
  return { rate, ok, failed, errorRate, state };
}
