/**
 * Maps a positive number to a bucket of relative width 2^-7 (0.78%) and back, from the bits of the IEEE
 * double: exponent plus the top 7 mantissa bits. Only integer shifts, no logarithm, so the buckets are the
 * same in Node and in a browser (engineering.md). A bucket's representative is its midpoint, at most 0.39%
 * from any value in it (worst case 2^-8 at a bucket edge): the 1% bound of MP 4.5 with room to spare. The bound
 * holds for normal doubles; values below 2.2e-308 are kept but their error is not bounded.
 */
export class BucketIndexer {
  readonly #view = new DataView(new ArrayBuffer(8)); // scratch: fully written before every read

  /** Bucket key of `x` (> 0, finite). Keys are ordered like the values. */
  key(x: number): number {
    this.#view.setFloat64(0, x, false);
    return this.#view.getUint32(0, false) >>> 13;
  }

  /** The midpoint of a bucket. */
  value(key: number): number {
    this.#view.setUint32(0, ((key << 13) | (1 << 12)) >>> 0, false);
    this.#view.setUint32(4, 0, false);
    return this.#view.getFloat64(0, false);
  }
}

/** Counts of observed values in log-spaced buckets: percentiles with at most 1% relative error. */
export class LogHistogram {
  readonly #indexer: BucketIndexer;
  readonly #counts = new Map<number, number>();
  #zeros = 0;
  #n = 0;
  #sum = 0;
  #sorted: number[] | undefined;

  constructor(indexer: BucketIndexer) {
    this.#indexer = indexer;
  }

  get count(): number {
    return this.#n;
  }

  /** Sum of the exact values added (not of the bucket midpoints). */
  get sum(): number {
    return this.#sum;
  }

  /** Add one observation; it must be a finite number >= 0. */
  add(x: number): void {
    if (!(x >= 0 && x < Infinity))
      throw new RangeError(`observation must be finite and >= 0, got ${x}`);
    this.#n++;
    this.#sum += x;
    if (x === 0) {
      this.#zeros++;
      return;
    }
    const key = this.#indexer.key(x);
    const seen = this.#counts.get(key);
    if (seen === undefined) {
      this.#counts.set(key, 1);
      this.#sorted = undefined;
    } else {
      this.#counts.set(key, seen + 1);
    }
  }

  /** Add everything `other` holds (same indexer assumed). */
  merge(other: LogHistogram): void {
    this.#n += other.#n;
    this.#sum += other.#sum;
    this.#zeros += other.#zeros;
    for (const [key, count] of other.#counts) {
      const seen = this.#counts.get(key);
      if (seen === undefined) {
        this.#counts.set(key, count);
        this.#sorted = undefined;
      } else {
        this.#counts.set(key, seen + count);
      }
    }
  }

  /**
   * The q-quantile by the nearest-rank rule (the value at rank ceil(q n)), to within 0.4% of the exact
   * order statistic. NaN when empty.
   */
  quantile(q: number): number {
    if (!(q >= 0 && q <= 1)) throw new RangeError(`q must be in [0, 1], got ${q}`);
    if (this.#n === 0) return Number.NaN;
    let rank = Math.max(1, Math.ceil(q * this.#n));
    if (rank <= this.#zeros) return 0;
    rank -= this.#zeros;
    this.#sorted ??= [...this.#counts.keys()].sort((a, b) => a - b);
    for (const key of this.#sorted) {
      rank -= this.#counts.get(key) as number;
      if (rank <= 0) return this.#indexer.value(key);
    }
    throw new Error("histogram counts are inconsistent"); // unreachable: rank <= n
  }
}
