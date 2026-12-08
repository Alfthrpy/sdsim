import type { RandomStream } from "../rng/streams.ts";

/**
 * Service-time distributions with mean 1 / mu, built from exponential draws only (so every draw goes
 * through the deterministic logarithm). `erlang4` has cv 0.5, `hyper2` has cv 2 (balanced means).
 */
export type ServiceKind = "exponential" | "deterministic" | "erlang4" | "hyper2";

const HYPER_P = 0.5 * (1 + Math.sqrt(3 / 5)); // balanced two-phase hyperexponential, cv^2 = 4

export function serviceSampler(kind: ServiceKind, mu: number, rng: RandomStream): () => number {
  if (!(mu > 0 && mu < Infinity))
    throw new RangeError(`mu must be a positive finite number, got ${mu}`);
  switch (kind) {
    case "exponential":
      return () => rng.exponential(mu);
    case "deterministic":
      return () => 1 / mu;
    case "erlang4":
      return () =>
        rng.exponential(4 * mu) +
        rng.exponential(4 * mu) +
        rng.exponential(4 * mu) +
        rng.exponential(4 * mu);
    case "hyper2":
      return () =>
        rng.uniform() < HYPER_P
          ? rng.exponential(2 * HYPER_P * mu)
          : rng.exponential(2 * (1 - HYPER_P) * mu);
    default:
      throw new RangeError(`unknown service kind: ${String(kind)}`);
  }
}

/**
 * A service time with the given mean and coefficient of variation `cv` (standard deviation over mean), built
 * from exponential draws only. It matches the first two moments exactly, which is all the mean-value results
 * (Pollaczek-Khinchine) depend on:
 * - cv = 1: exponential;
 * - cv < 1: a mixture of Erlang-(k-1) and Erlang-k with the same rate (Tijms), k = ceil(1 / cv^2);
 * - cv > 1: two-phase hyperexponential with balanced means.
 * It is not a gamma distribution: for cv != 1 the tail differs from a gamma of the same mean and cv.
 */
export function meanCvSampler(mean: number, cv: number, rng: RandomStream): () => number {
  if (!(mean > 0 && mean < Infinity))
    throw new RangeError(`mean must be a positive finite number, got ${mean}`);
  if (!(cv > 0 && cv < Infinity))
    throw new RangeError(`cv must be a positive finite number, got ${cv}`);
  const cv2 = cv * cv;
  if (cv2 === 1) return () => rng.exponential(1 / mean);
  if (cv2 > 1) {
    const p = 0.5 * (1 + Math.sqrt((cv2 - 1) / (cv2 + 1)));
    const fast = (2 * p) / mean;
    const slow = (2 * (1 - p)) / mean;
    return () => (rng.uniform() < p ? rng.exponential(fast) : rng.exponential(slow));
  }
  const k = Math.ceil(1 / cv2);
  if (k > 64) throw new RangeError(`cv ${cv} is too small for this sampler (needs cv >= 0.125)`);
  // Erlang-(k-1) with probability p, Erlang-k otherwise, both with rate mu: mean (k - p) / mu, cv^2 as asked.
  const p = (k * cv2 - Math.sqrt(k * (1 + cv2) - k * k * cv2)) / (1 + cv2);
  const mu = (k - p) / mean;
  return () => {
    const phases = rng.uniform() < p ? k - 1 : k;
    let total = 0;
    for (let i = 0; i < phases; i++) total += rng.exponential(mu);
    return total;
  };
}
