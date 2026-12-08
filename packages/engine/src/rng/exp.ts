import { deterministicLog } from "./log.ts";

const LN2 = 0.6931471805599453;

/**
 * Natural exponential for -700 <= y <= 0, using only +, -, * and / (and exact halvings), so it gives the
 * same bits in Node and in Chromium (`Math.exp` and `Math.pow` are not specified to the last bit; the same
 * reason as `deterministicLog`). Relative error below 1e-14 for |y| <= 42 (the Zipf range) and below 1e-13 down to -700. Needed for Zipf weights `k^-s`.
 */
export function deterministicExp(y: number): number {
  if (!(y >= -700 && y <= 0))
    throw new RangeError(`deterministicExp needs -700 <= y <= 0, got ${y}`);
  // y = r - n ln 2 with r in [0, ln 2): exp(y) = exp(r) / 2^n
  const n = Math.ceil(-y / LN2);
  const r = y + n * LN2;
  // Taylor series of exp(r), r < 0.7: 20 terms leave an error below 1e-20
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= 20; i++) {
    term = (term * r) / i;
    sum += term;
  }
  for (let i = 0; i < n; i++) sum /= 2;
  return sum;
}

/** `k^-s` for k >= 1 and s >= 0, from `deterministicExp` and `deterministicLog`. */
export function inversePower(k: number, s: number): number {
  if (s === 0 || k === 1) return 1;
  return deterministicExp(s * deterministicLog(1 / k));
}
