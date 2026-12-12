// Node state for the replay, derived from the recorded per-second series (docs/design/lab-flow.md section 2).
// The thresholds are illustrative and the UI says so with the honesty badge.
import type { Recording } from "../sim/types.ts";

export type NodeState = "ok" | "strained" | "failing";

const SMOOTH_S = 5;

function meanAround(values: readonly number[], at: number): number {
  let sum = 0;
  let n = 0;
  for (let s = Math.max(0, at - SMOOTH_S + 1); s <= at && s < values.length; s++) {
    const v = values[s] as number;
    if (!Number.isNaN(v)) {
      sum += v;
      n++;
    }
  }
  return n === 0 ? Number.NaN : sum / n;
}

/** The state of `nodeId` (a node of type `type`) at second `at` of the recording. */
export function stateAt(rec: Recording, nodeId: string, type: string, at: number): NodeState {
  const s = Math.max(0, Math.min(Math.floor(at), Math.floor(rec.endTime) - 1));
  if (type === "client") {
    const err = meanAround(rec.logical.errorRate, s);
    if (err >= 0.05) return "failing";
    return err >= 0.01 ? "strained" : "ok";
  }
  const series = rec.nodes[nodeId];
  if (series === undefined) return "ok";
  const err = meanAround(series.errorRate, s);
  if (err >= 0.05) return "failing";
  // A cache has no slots to keep busy: only its errors count.
  if (type === "cache") return err >= 0.01 ? "strained" : "ok";
  const util = meanAround(series.utilization, s);
  const queueNow = meanAround(series.queue, s);
  const queueBefore = meanAround(series.queue, s - 10);
  if (util >= 0.95 && queueNow > queueBefore + 1) return "failing";
  let waited = s >= 9;
  for (let i = Math.max(0, s - 9); i <= s && waited; i++) waited = (series.queue[i] ?? 0) >= 1;
  if (util >= 0.7 || waited || err >= 0.01) return "strained";
  return "ok";
}

/** A per-second series smoothed with a trailing mean, for charts. */
export function smooth(values: readonly number[], width = SMOOTH_S): number[] {
  return values.map((_, i) => windowMean(values, i, width));
}

function windowMean(values: readonly number[], at: number, width: number): number {
  let sum = 0;
  let n = 0;
  for (let s = Math.max(0, at - width + 1); s <= at; s++) {
    const v = values[s] as number;
    if (!Number.isNaN(v)) {
      sum += v;
      n++;
    }
  }
  return n === 0 ? Number.NaN : sum / n;
}
