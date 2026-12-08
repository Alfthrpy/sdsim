import { inversePower } from "./exp.ts";
import type { RandomStream } from "./streams.ts";

/** Most keys a sampler accepts (the contract limit of `traffic.keys`). */
export const MAX_KEYS = 1_000_000;
/** Largest skew a sampler accepts (the contract limit of `traffic.skew`). */
export const MAX_SKEW = 3;

/**
 * Keys 0 .. keys-1 with Zipf popularity: key `i` is drawn with probability proportional to `(i + 1) ^ -skew`.
 * Key 0 is the most popular; skew 0 is uniform. Inverse-CDF sampling on a table of partial sums built from
 * deterministic arithmetic only, so a seed gives the same keys in Node and in Chromium. The table is built
 * when the sampler is made (O(keys), 8 bytes per key); skew 0 builds nothing.
 */
export function zipfSampler(keys: number, skew: number, rng: RandomStream): () => number {
  if (!Number.isInteger(keys) || keys < 1 || keys > MAX_KEYS) {
    throw new RangeError(`keys must be an integer in [1, ${MAX_KEYS}], got ${keys}`);
  }
  if (!(skew >= 0 && skew <= MAX_SKEW)) {
    throw new RangeError(`skew must be in [0, ${MAX_SKEW}], got ${skew}`);
  }
  if (skew === 0 || keys === 1) return () => Math.floor(rng.uniform() * keys);
  const cumulative = new Float64Array(keys);
  let total = 0;
  for (let i = 0; i < keys; i++) {
    total += inversePower(i + 1, skew);
    cumulative[i] = total;
  }
  return () => {
    const target = rng.uniform() * total;
    // first index whose partial sum exceeds the target
    let low = 0;
    let high = keys - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((cumulative[mid] as number) > target) high = mid;
      else low = mid + 1;
    }
    return low;
  };
}

/** Probability of key `i` under the same law (for checks and for a cache's expected hit ratio). */
export function zipfProbability(keys: number, skew: number, i: number): number {
  let total = 0;
  for (let k = 1; k <= keys; k++) total += inversePower(k, skew);
  return inversePower(i + 1, skew) / total;
}
