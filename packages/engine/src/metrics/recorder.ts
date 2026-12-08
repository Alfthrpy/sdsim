import { BucketIndexer } from "./histogram.ts";
import { Buckets, Counter, Gauge, LatencySeries } from "./series.ts";

/** How an attempt at a node ended. `ok` is useful work; the other three are failed attempts. */
export type AttemptOutcome = "ok" | "error" | "timeout" | "rejected";

/** How a logical request ended for the client. Only `ok` counts as goodput. */
export type LogicalOutcome = "ok" | "error" | "shed" | "deadline";

/** Little's law for one boundary over a run: L = lambda W, from the run's own counters. */
export interface LittleCheck {
  /** Time-average number inside the boundary. */
  readonly L: number;
  /** Arrivals per unit of time. */
  readonly lambda: number;
  /** Mean time inside, over the requests that left. */
  readonly W: number;
  /** |L - lambda W| / L; NaN when nothing arrived. */
  readonly relativeError: number;
}

/** Metrics of one node over a window, in simulated seconds (the lab runtime converts to ms). */
export interface NodeMetrics {
  readonly arrivalsRps: number;
  /** MP 4.5 `throughput_rps`: attempts completed at the node, useful or not. */
  readonly throughputRps: number;
  /** MP 4.5 `attempt_error_rate`: failed attempts over attempts completed; NaN if none completed. */
  readonly attemptErrorRate: number;
  /** MP 4.5 `utilization`: busy slots over total slots (time-average). */
  readonly utilization: number;
  readonly queueLengthMean: number;
  readonly queueLengthMax: number;
  readonly queueAgeMax: number;
  readonly inFlightMean: number;
  /** Attempt latency at the node; NaN if none completed. */
  readonly latencyP50: number;
  readonly latencyP95: number;
  readonly latencyP99: number;
}

/** Metrics of the client's view over a window. */
export interface LogicalMetrics {
  /** MP 4.5 `offered_rps`: new logical requests from clients. */
  readonly offeredRps: number;
  /** MP 4.5 `goodput_rps`: logical requests whose first successful reply came in time, counted once. */
  readonly goodputRps: number;
  /** MP 4.5 `error_rate`: logical requests that finally failed over those that finished; NaN if none finished. */
  readonly errorRate: number;
  /** Over all logical requests, a timed-out one at its deadline (censored); simulated seconds. */
  readonly latencyP50: number;
  readonly latencyP95: number;
  readonly latencyP99: number;
}

const rate = (count: number, from: number, to: number): number => count / (to - from);

/** Series of one node: what every component records the same way, so the metrics mean the same everywhere. */
export class NodeProbe {
  readonly id: string;
  readonly slots: number;
  readonly arrivals: Counter;
  readonly completed: Counter;
  readonly errors: Counter;
  readonly timeouts: Counter;
  readonly rejected: Counter;
  readonly busy: Gauge;
  readonly queueLength: Gauge;
  readonly queueAge: Gauge;
  readonly inFlight: Gauge;
  readonly latency: LatencySeries;
  #open = 0;

  constructor(id: string, slots: number, series: Recorder) {
    this.id = id;
    this.slots = slots;
    this.arrivals = series.counter(id, "arrivals");
    this.completed = series.counter(id, "completed");
    this.errors = series.counter(id, "errors");
    this.timeouts = series.counter(id, "timeouts");
    this.rejected = series.counter(id, "rejected");
    this.busy = series.gauge(id, "busy");
    this.queueLength = series.gauge(id, "queue_length");
    this.queueAge = series.gauge(id, "queue_age");
    this.inFlight = series.gauge(id, "in_flight");
    this.latency = series.latency(id, "latency");
  }

  /** An attempt reached the node. */
  arrive(t: number): void {
    this.arrivals.add(t);
    this.inFlight.set(t, ++this.#open);
  }

  /** An attempt left the node after `sojourn` simulated seconds in it. */
  finish(t: number, sojourn: number, outcome: AttemptOutcome): void {
    this.completed.add(t);
    if (outcome === "error") this.errors.add(t);
    else if (outcome === "timeout") this.timeouts.add(t);
    else if (outcome === "rejected") this.rejected.add(t);
    this.latency.add(t, sojourn);
    this.inFlight.set(t, --this.#open);
  }

  /** The metrics of the whole buckets of [from, to). */
  metrics(from: number, to: number): NodeMetrics {
    const done = this.completed.sum(from, to);
    const failed =
      this.errors.sum(from, to) + this.timeouts.sum(from, to) + this.rejected.sum(from, to);
    return {
      arrivalsRps: rate(this.arrivals.sum(from, to), from, to),
      throughputRps: rate(done, from, to),
      attemptErrorRate: done === 0 ? Number.NaN : failed / done,
      utilization: this.busy.mean(from, to) / this.slots,
      queueLengthMean: this.queueLength.mean(from, to),
      queueLengthMax: this.queueLength.max(from, to),
      queueAgeMax: this.queueAge.max(from, to),
      inFlightMean: this.inFlight.mean(from, to),
      latencyP50: this.latency.quantile(0.5, from, to),
      latencyP95: this.latency.quantile(0.95, from, to),
      latencyP99: this.latency.quantile(0.99, from, to),
    };
  }

  /** Little's law over the whole run; meaningful when the run starts empty and drains (PLAN 9.1). */
  little(endTime: number): LittleCheck {
    const L = this.inFlight.area / endTime;
    const lambda = this.arrivals.total / endTime;
    const W = this.latency.sum / this.latency.count;
    return { L, lambda, W, relativeError: Math.abs(L - lambda * W) / L };
  }
}

/** The client's view: logical requests, however many attempts each took (MP 4.5). */
export class LogicalProbe {
  readonly offered: Counter;
  readonly goodput: Counter;
  readonly failed: Counter;
  readonly shed: Counter;
  readonly inFlight: Gauge;
  readonly latency: LatencySeries;
  #open = 0;

  constructor(series: Recorder) {
    this.offered = series.counter("logical", "offered");
    this.goodput = series.counter("logical", "goodput");
    this.failed = series.counter("logical", "failed");
    this.shed = series.counter("logical", "shed");
    this.inFlight = series.gauge("logical", "in_flight");
    this.latency = series.latency("logical", "latency");
  }

  /** A client issued a new logical request (not a retry of an earlier one). */
  offer(t: number): void {
    this.offered.add(t);
    this.inFlight.set(t, ++this.#open);
  }

  /**
   * The logical request ended for the client after `latency` seconds. Pass the deadline as the latency of
   * a request that timed out, so shortening a timeout cannot hide slow requests (MP 4.5).
   */
  finish(t: number, latency: number, outcome: LogicalOutcome): void {
    if (outcome === "ok") this.goodput.add(t);
    else {
      this.failed.add(t);
      if (outcome === "shed") this.shed.add(t);
    }
    this.latency.add(t, latency);
    this.inFlight.set(t, --this.#open);
  }

  metrics(from: number, to: number): LogicalMetrics {
    const ok = this.goodput.sum(from, to);
    const failed = this.failed.sum(from, to);
    return {
      offeredRps: rate(this.offered.sum(from, to), from, to),
      goodputRps: rate(ok, from, to),
      errorRate: ok + failed === 0 ? Number.NaN : failed / (ok + failed),
      latencyP50: this.latency.quantile(0.5, from, to),
      latencyP95: this.latency.quantile(0.95, from, to),
      latencyP99: this.latency.quantile(0.99, from, to),
    };
  }

  little(endTime: number): LittleCheck {
    const L = this.inFlight.area / endTime;
    const lambda = this.offered.total / endTime;
    const W = this.latency.sum / this.latency.count;
    return { L, lambda, W, relativeError: Math.abs(L - lambda * W) / L };
  }
}

/** Everything recorded about one run, as plain data (structured-cloneable): what the replay and the UI read. */
export interface RunRecord {
  readonly bucketSeconds: number;
  readonly endTime: number;
  /** Number of whole or partial buckets that cover [0, endTime]. */
  readonly buckets: number;
  readonly counters: ReadonlyArray<{ owner: string; name: string; values: number[] }>;
  /** Time-average and maximum per bucket. */
  readonly gauges: ReadonlyArray<{ owner: string; name: string; mean: number[]; max: number[] }>;
  readonly latencies: ReadonlyArray<{
    owner: string;
    name: string;
    table: Array<{ count: number; p50: number; p95: number; p99: number }>;
  }>;
}

/**
 * The recorder of one run: named series (a counter, a gauge or a latency series per owner and name) in fixed
 * buckets of simulated time. Components record through `node`, `edge` and `logical`; they never compute a
 * metric themselves. Series are listed in creation order, so the record is deterministic.
 */
export class Recorder {
  readonly buckets: Buckets;
  readonly logical: LogicalProbe;
  readonly #indexer = new BucketIndexer();
  readonly #counters = new Map<string, { owner: string; name: string; series: Counter }>();
  readonly #gauges = new Map<string, { owner: string; name: string; series: Gauge }>();
  readonly #latencies = new Map<string, { owner: string; name: string; series: LatencySeries }>();
  readonly #nodes = new Map<string, NodeProbe>();
  #closedAt: number | undefined;

  constructor(bucketSeconds = 1) {
    this.buckets = new Buckets(bucketSeconds);
    this.logical = new LogicalProbe(this);
  }

  counter(owner: string, name: string): Counter {
    const key = `${owner}\u0000${name}`;
    let entry = this.#counters.get(key);
    if (entry === undefined) {
      entry = { owner, name, series: new Counter(this.buckets) };
      this.#counters.set(key, entry);
    }
    return entry.series;
  }

  gauge(owner: string, name: string, initial = 0): Gauge {
    const key = `${owner}\u0000${name}`;
    let entry = this.#gauges.get(key);
    if (entry === undefined) {
      entry = { owner, name, series: new Gauge(this.buckets, initial) };
      this.#gauges.set(key, entry);
    }
    return entry.series;
  }

  latency(owner: string, name: string): LatencySeries {
    const key = `${owner}\u0000${name}`;
    let entry = this.#latencies.get(key);
    if (entry === undefined) {
      entry = { owner, name, series: new LatencySeries(this.buckets, this.#indexer) };
      this.#latencies.set(key, entry);
    }
    return entry.series;
  }

  /** The standard series of a node with `slots` servers, threads or connections (`slots` >= 1). */
  node(id: string, slots = 1): NodeProbe {
    let probe = this.#nodes.get(id);
    if (probe === undefined) {
      if (!Number.isInteger(slots) || slots < 1) {
        throw new RangeError(`slots must be an integer >= 1, got ${slots}`);
      }
      probe = new NodeProbe(id, slots, this);
      this.#nodes.set(id, probe);
    }
    return probe;
  }

  /** Requests per bucket on the edge `from -> to`. */
  edge(from: string, to: string): Counter {
    return this.counter(`${from}->${to}`, "calls");
  }

  /**
   * MP 4.5 `amplification`: attempts that reached the node over logical requests offered, in the buckets
   * of [from, to); NaN when nothing was offered.
   */
  amplification(nodeId: string, from: number, to: number): number {
    const offered = this.logical.offered.sum(from, to);
    return offered === 0 ? Number.NaN : this.node(nodeId).arrivals.sum(from, to) / offered;
  }

  /** Carry every gauge to `endTime`. Call once when the run ends, before reading any final window. */
  close(endTime: number): void {
    for (const { series } of this.#gauges.values()) series.close(endTime);
    this.#closedAt = endTime;
  }

  get closedAt(): number | undefined {
    return this.#closedAt;
  }

  /** The recorded series as plain data. Needs `close` first. */
  record(): RunRecord {
    const endTime = this.#closedAt;
    if (endTime === undefined) throw new Error("close(endTime) the recorder before record()");
    const n = Math.max(1, Math.ceil(endTime / this.buckets.width));
    return {
      bucketSeconds: this.buckets.width,
      endTime,
      buckets: n,
      counters: [...this.#counters.values()].map((e) => ({
        owner: e.owner,
        name: e.name,
        values: e.series.values(n),
      })),
      gauges: [...this.#gauges.values()].map((e) => ({
        owner: e.owner,
        name: e.name,
        mean: e.series.means(n),
        max: e.series.maxima(n),
      })),
      latencies: [...this.#latencies.values()].map((e) => ({
        owner: e.owner,
        name: e.name,
        table: e.series.table(n),
      })),
    };
  }
}
