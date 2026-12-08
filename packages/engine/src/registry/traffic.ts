import type { Problem } from "./problems.ts";
import { RegistryError } from "./problems.ts";
import { MAX_KEYS, MAX_SKEW } from "../rng/zipf.ts";

/** The `traffic` block of a lab spec (contract `lab-spec.schema.json`), as the lab runtime passes it on. */
export interface Traffic {
  /** Rate steps: from `at_s` on, requests arrive at `rate` per second until the next step; sorted by time. */
  readonly schedule: ReadonlyArray<{ readonly at_s: number; readonly rate: number }>;
  /** Share of requests that are reads, 0 to 1 (default 1). */
  readonly read_share?: number;
  /** Number of distinct keys (default 1000). */
  readonly keys?: number;
  /** Zipf exponent of key popularity, 0 (uniform) to 3 (default 0). */
  readonly skew?: number;
}

/** `Traffic` with every default filled in; what `NodeEnv.traffic` holds. */
export interface ResolvedTraffic {
  readonly schedule: ReadonlyArray<{ readonly at_s: number; readonly rate: number }>;
  readonly readShare: number;
  readonly keys: number;
  readonly skew: number;
}

export const NO_TRAFFIC: ResolvedTraffic = { schedule: [], readShare: 1, keys: 1000, skew: 0 };

/** Fill defaults and check ranges (rule C04); the schema checks the same, this guards a caller that skipped it. */
export function resolveTraffic(traffic: Traffic): ResolvedTraffic {
  const problems: Problem[] = [];
  const bad = (path: string, message: string): number =>
    problems.push({ rule: "C04", path, message });
  const schedule = traffic.schedule;
  if (!Array.isArray(schedule)) bad("traffic.schedule", "must be a list");
  else {
    let last = -1;
    schedule.forEach((step, i) => {
      if (!(step.at_s >= 0) || !Number.isFinite(step.at_s))
        bad(`traffic.schedule[${i}].at_s`, "must be a number of seconds, 0 or more");
      else if (step.at_s <= last)
        bad(`traffic.schedule[${i}].at_s`, "steps must be in increasing time order");
      else last = step.at_s;
      if (!(step.rate >= 0) || !Number.isFinite(step.rate))
        bad(`traffic.schedule[${i}].rate`, "must be 0 or more");
    });
  }
  const readShare = traffic.read_share ?? 1;
  if (!(readShare >= 0 && readShare <= 1)) bad("traffic.read_share", "must be between 0 and 1");
  const keys = traffic.keys ?? 1000;
  if (!Number.isInteger(keys) || keys < 1 || keys > MAX_KEYS)
    bad("traffic.keys", `must be an integer from 1 to ${MAX_KEYS}`);
  const skew = traffic.skew ?? 0;
  if (!(skew >= 0 && skew <= MAX_SKEW)) bad("traffic.skew", `must be between 0 and ${MAX_SKEW}`);
  if (problems.length > 0) throw new RegistryError("traffic", problems);
  return { schedule: schedule.map((s) => ({ at_s: s.at_s, rate: s.rate })), readShare, keys, skew };
}
