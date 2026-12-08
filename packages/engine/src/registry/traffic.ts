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

export const NO_TRAFFIC: ResolvedTraffic = Object.freeze({
  schedule: Object.freeze([]),
  readShare: 1,
  keys: 1000,
  skew: 0,
});

/** The contract limits (`contract/RULES.md`): a rate of at most 500 per second, a step time of at most 3600 s. */
const MAX_RATE = 500;
const MAX_STEP_S = 3600;

/**
 * Fill defaults and check ranges, as the lab spec schema does, so a caller that skipped the schema gets a
 * `RegistryError` and not a crash: C04 for a value out of range, C13 for steps out of order. Steps with the
 * same time are allowed (the last one wins), as the contract allows them.
 */
export function resolveTraffic(traffic: Traffic): ResolvedTraffic {
  const problems: Problem[] = [];
  const add = (rule: string, path: string, message: string): void => {
    problems.push({ rule, path, message });
  };
  const schedule = traffic.schedule;
  const steps: Array<{ at_s: number; rate: number }> = [];
  if (!Array.isArray(schedule)) add("C04", "traffic.schedule", "must be a list");
  else {
    let last = 0;
    schedule.forEach((step, i) => {
      const at = `traffic.schedule[${i}]`;
      if (typeof step !== "object" || step === null) {
        add("C04", at, "must be an object with at_s and rate");
        return;
      }
      if (!Number.isFinite(step.at_s) || step.at_s < 0 || step.at_s > MAX_STEP_S)
        add("C04", `${at}.at_s`, `must be a time from 0 to ${MAX_STEP_S} seconds`);
      else if (step.at_s < last) add("C13", `${at}.at_s`, "steps must be sorted by time");
      else last = step.at_s;
      if (!Number.isFinite(step.rate) || step.rate < 0 || step.rate > MAX_RATE)
        add("C04", `${at}.rate`, `must be from 0 to ${MAX_RATE} requests per second`);
      steps.push({ at_s: step.at_s, rate: step.rate });
    });
  }
  const readShare = traffic.read_share ?? 1;
  if (!(readShare >= 0 && readShare <= 1))
    add("C04", "traffic.read_share", "must be between 0 and 1");
  const keys = traffic.keys ?? 1000;
  if (!Number.isInteger(keys) || keys < 1 || keys > MAX_KEYS)
    add("C04", "traffic.keys", `must be an integer from 1 to ${MAX_KEYS}`);
  const skew = traffic.skew ?? 0;
  if (!(skew >= 0 && skew <= MAX_SKEW))
    add("C04", "traffic.skew", `must be between 0 and ${MAX_SKEW}`);
  if (problems.length > 0) throw new RegistryError("traffic", problems);
  return Object.freeze({ schedule: Object.freeze(steps), readShare, keys, skew });
}
