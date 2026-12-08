import { BucketIndexer, LogHistogram } from "./histogram.ts";

/** Fixed time buckets of simulated time (MP 4.5: 1 s). */
export class Buckets {
  readonly width: number;

  constructor(width: number) {
    if (!(width > 0 && width < Infinity))
      throw new RangeError(`bucket width must be > 0, got ${width}`);
    this.width = width;
  }

  index(t: number): number {
    if (!(t >= 0 && t < Infinity)) throw new RangeError(`time must be finite and >= 0, got ${t}`);
    return Math.floor(t / this.width);
  }

  /** Seconds covered by the whole buckets of [from, to): the divisor of a rate over that window. */
  span(from: number, to: number): number {
    const [first, end] = this.range(from, to);
    return (end - first) * this.width;
  }

  /**
   * The whole buckets of the window [from, to): bucket i is in when from <= i * width and
   * (i + 1) * width <= to. A window that is a multiple of the width is exact.
   */
  range(from: number, to: number): [number, number] {
    return [
      Math.ceil(from / this.width),
      Math.max(Math.ceil(from / this.width), Math.floor(to / this.width)),
    ];
  }
}

/** Events per bucket (arrivals, completions, errors, hits, edge calls). */
export class Counter {
  readonly #buckets: Buckets;
  #counts: number[] = [];
  #total = 0;

  constructor(buckets: Buckets) {
    this.#buckets = buckets;
  }

  add(t: number, n = 1): void {
    const i = this.#buckets.index(t);
    while (this.#counts.length <= i) this.#counts.push(0);
    this.#counts[i] = (this.#counts[i] as number) + n;
    this.#total += n;
  }

  get total(): number {
    return this.#total;
  }

  /** Events in the whole buckets of [from, to). */
  sum(from: number, to: number): number {
    const [first, end] = this.#buckets.range(from, to);
    let s = 0;
    for (let i = first; i < end && i < this.#counts.length; i++) s += this.#counts[i] as number;
    return s;
  }

  /** Counts per bucket for the first `n` buckets. */
  values(n: number): number[] {
    return Array.from({ length: n }, (_, i) => this.#counts[i] ?? 0);
  }
}

/**
 * A level that changes over time (busy slots, queue length, requests in flight): its time-average and
 * maximum per bucket. A level that is set and replaced at the same instant still counts towards `max`
 * (a component should set a level only when it is settled); it adds nothing to the mean. `set(t, v)` says the level is `v` from `t` on; `close(t)` carries the last level to
 * `t`, and must be called before reading a window that reaches the end of the run.
 */
export class Gauge {
  readonly #buckets: Buckets;
  #area: number[] = [];
  #max: number[] = [];
  #value: number;
  #since = 0;
  #totalArea = 0;

  constructor(buckets: Buckets, initial = 0) {
    this.#buckets = buckets;
    this.#value = initial;
  }

  get current(): number {
    return this.#value;
  }

  /** The level from `t` on. `t` must not go back. */
  set(t: number, value: number): void {
    this.#advance(t);
    this.#value = value;
    const i = this.#buckets.index(t);
    while (this.#max.length <= i) this.#max.push(0);
    if (value > (this.#max[i] as number)) this.#max[i] = value;
  }

  /** Carry the current level up to `t` (the end of the run, or the time of a snapshot). */
  close(t: number): void {
    this.#advance(t);
  }

  #advance(t: number): void {
    if (t < this.#since) throw new RangeError(`gauge time went back: ${t} < ${this.#since}`);
    const w = this.#buckets.width;
    let from = this.#since;
    let i = this.#buckets.index(from);
    while (from < t) {
      const edge = (i + 1) * w;
      const to = edge < t ? edge : t;
      while (this.#area.length <= i) this.#area.push(0);
      while (this.#max.length <= i) this.#max.push(0);
      this.#area[i] = (this.#area[i] as number) + this.#value * (to - from);
      if (this.#value > (this.#max[i] as number)) this.#max[i] = this.#value;
      this.#totalArea += this.#value * (to - from);
      from = to;
      i++;
    }
    this.#since = t;
  }

  /** Seconds of bucket `i` that the gauge has been carried through (a partial last bucket is shorter). */
  #covered(i: number): number {
    const w = this.#buckets.width;
    return Math.min(w, Math.max(0, this.#since - i * w));
  }

  /**
   * Time-average over the whole buckets of [from, to), over the time the gauge was carried through
   * (so a partial last bucket is not diluted); NaN when that time is zero.
   */
  mean(from: number, to: number): number {
    const [first, end] = this.#buckets.range(from, to);
    let area = 0;
    let time = 0;
    for (let i = first; i < end; i++) {
      area += this.#area[i] ?? 0;
      time += this.#covered(i);
    }
    return time > 0 ? area / time : Number.NaN;
  }

  /** Largest level seen in the whole buckets of [from, to). */
  max(from: number, to: number): number {
    const [first, end] = this.#buckets.range(from, to);
    let m = 0;
    for (let i = first; i < end && i < this.#max.length; i++)
      m = Math.max(m, this.#max[i] as number);
    return m;
  }

  /** Integral of the level over [0, last time carried]: the numerator of L in Little's law. */
  get area(): number {
    return this.#totalArea;
  }

  /** Per bucket time-average over the time covered (0 for a bucket not reached). */
  means(n: number): number[] {
    return Array.from({ length: n }, (_, i) => {
      const covered = this.#covered(i);
      return covered > 0 ? (this.#area[i] ?? 0) / covered : 0;
    });
  }

  maxima(n: number): number[] {
    return Array.from({ length: n }, (_, i) => this.#max[i] ?? 0);
  }
}

/** Durations per bucket: count, mean and percentiles (at most 1% relative error), for any window. */
export class LatencySeries {
  readonly #buckets: Buckets;
  readonly #indexer: BucketIndexer;
  readonly #perBucket: Array<LogHistogram | undefined> = [];
  readonly #all: LogHistogram;

  constructor(buckets: Buckets, indexer: BucketIndexer) {
    this.#buckets = buckets;
    this.#indexer = indexer;
    this.#all = new LogHistogram(indexer);
  }

  /** One observation, filed under the bucket of time `t` (the time it ended). */
  add(t: number, duration: number): void {
    const i = this.#buckets.index(t);
    while (this.#perBucket.length <= i) this.#perBucket.push(undefined);
    let h = this.#perBucket[i];
    if (h === undefined) {
      h = new LogHistogram(this.#indexer);
      this.#perBucket[i] = h;
    }
    h.add(duration);
    this.#all.add(duration);
  }

  get count(): number {
    return this.#all.count;
  }

  /** Sum of every duration added: the numerator of W in Little's law. */
  get sum(): number {
    return this.#all.sum;
  }

  #window(from: number, to: number): LogHistogram {
    const [first, end] = this.#buckets.range(from, to);
    const merged = new LogHistogram(this.#indexer);
    for (let i = first; i < end && i < this.#perBucket.length; i++) {
      const h = this.#perBucket[i];
      if (h !== undefined) merged.merge(h);
    }
    return merged;
  }

  /** The q-quantile of the observations that ended in the whole buckets of [from, to); NaN if none. */
  quantile(q: number, from: number, to: number): number {
    return this.#window(from, to).quantile(q);
  }

  /** Mean of the observations that ended in [from, to); NaN if none. */
  mean(from: number, to: number): number {
    const h = this.#window(from, to);
    return h.count === 0 ? Number.NaN : h.sum / h.count;
  }

  /** Per bucket: count, p50, p95, p99 (NaN where empty), for the first `n` buckets. */
  table(n: number): Array<{ count: number; p50: number; p95: number; p99: number }> {
    return Array.from({ length: n }, (_, i) => {
      const h = this.#perBucket[i];
      return h === undefined
        ? { count: 0, p50: Number.NaN, p95: Number.NaN, p99: Number.NaN }
        : { count: h.count, p50: h.quantile(0.5), p95: h.quantile(0.95), p99: h.quantile(0.99) };
    });
  }
}
