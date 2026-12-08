import { describe, expect, test } from "vitest";
import {
  call,
  hold,
  Kernel,
  Pool,
  Recorder,
  reply,
  spawn,
  stream,
  type Node,
  type Process,
} from "../src/index.ts";
import { BucketIndexer, LogHistogram } from "../src/metrics/histogram.ts";
import { Buckets, Counter, Gauge, LatencySeries } from "../src/metrics/series.ts";

const indexer = new BucketIndexer();

describe("LogHistogram: percentiles within 1% (MP 4.5)", () => {
  /** The exact nearest-rank quantile of a list. */
  const exact = (xs: number[], q: number): number => {
    const sorted = Float64Array.from(xs).sort();
    return sorted[Math.max(1, Math.ceil(q * sorted.length)) - 1] as number;
  };

  test("every quantile of 200000 exponential draws is within 1% of the exact order statistic", () => {
    const rng = stream(1, "hist", "x");
    const xs = Array.from({ length: 200_000 }, () => rng.exponential(1 / 0.05));
    const h = new LogHistogram(indexer);
    for (const x of xs) h.add(x);
    for (const q of [0.001, 0.01, 0.1, 0.5, 0.9, 0.95, 0.99, 0.999, 1]) {
      expect(Math.abs(h.quantile(q) - exact(xs, q)) / exact(xs, q), `q=${q}`).toBeLessThan(0.01);
    }
  });

  test("the bound holds across 30 orders of magnitude, from 1e-12 to 1e18", () => {
    const h = new LogHistogram(indexer);
    const values: number[] = [];
    for (let e = -12; e <= 18; e += 0.37) values.push(10 ** e);
    for (const v of values) h.add(v);
    for (let i = 0; i < values.length; i++) {
      const q = (i + 1) / values.length;
      const want = exact(values, q);
      expect(Math.abs(h.quantile(q) - want) / want).toBeLessThan(0.01);
    }
  });

  test("zeros come first, the sum is exact, and bad observations are refused", () => {
    const h = new LogHistogram(indexer);
    for (const x of [0, 0, 3, 5]) h.add(x);
    expect(h.count).toBe(4);
    expect(h.sum).toBe(8);
    expect(h.quantile(0.5)).toBe(0);
    expect(Math.abs(h.quantile(1) - 5) / 5).toBeLessThan(0.01);
    expect(Number.isNaN(new LogHistogram(indexer).quantile(0.5))).toBe(true);
    for (const bad of [-1, Number.NaN, Infinity]) expect(() => h.add(bad)).toThrow(RangeError);
    expect(() => h.quantile(1.5)).toThrow(RangeError);
  });

  test("merging two histograms equals one histogram of everything", () => {
    const rng = stream(2, "hist", "m");
    const a = new LogHistogram(indexer);
    const b = new LogHistogram(indexer);
    const all = new LogHistogram(indexer);
    for (let i = 0; i < 5000; i++) {
      const x = rng.exponential(2);
      (i % 3 === 0 ? a : b).add(x);
      all.add(x);
    }
    a.merge(b);
    for (const q of [0.1, 0.5, 0.99]) expect(a.quantile(q)).toBe(all.quantile(q));
    expect(a.count).toBe(all.count);
  });

  test("bucket keys are ordered like values, and the midpoint is within 0.4% of any member", () => {
    let previous = -1;
    for (let x = 1e-6; x < 1e6; x *= 1.003) {
      const key = indexer.key(x);
      expect(key).toBeGreaterThanOrEqual(previous);
      previous = key;
      expect(Math.abs(indexer.value(key) - x) / x).toBeLessThan(0.004);
    }
  });
});

describe("Counter and Gauge: exact bucket arithmetic", () => {
  const buckets = new Buckets(1);

  test("counters sum over whole buckets of a window", () => {
    const c = new Counter(buckets);
    for (const t of [0.2, 0.9, 1.0, 2.5, 2.6, 2.7, 9.99]) c.add(t);
    c.add(3.1, 4);
    expect(c.total).toBe(11);
    expect(c.sum(0, 3)).toBe(6); // t = 0.2, 0.9, 1.0, 2.5, 2.6, 2.7
    expect(c.sum(2, 3)).toBe(3);
    expect(c.sum(3, 10)).toBe(5);
    expect(c.sum(0, 100)).toBe(11);
    expect(c.values(4)).toEqual([2, 1, 3, 4]);
  });

  test("a gauge integrates a level over bucket edges: mean and max per bucket", () => {
    const g = new Gauge(buckets);
    g.set(0.5, 2); // 0 until 0.5, then 2
    g.set(2.25, 6); // 2 until 2.25, then 6
    g.set(2.5, 0); // 6 from 2.25 to 2.5, then 0
    g.close(4);
    expect(g.means(4)).toEqual([1, 2, 6 * 0.25 + 2 * 0.25, 0]);
    expect(g.maxima(4)).toEqual([2, 2, 6, 0]);
    expect(g.mean(0, 4)).toBe((1 + 2 + 2 + 0) / 4);
    expect(g.max(0, 2)).toBe(2);
    expect(g.area).toBe(1 + 2 + 2);
    expect(g.current).toBe(0);
    expect(() => g.set(4, 1)).not.toThrow(); // closing at 4 left the clock at 4
    expect(() => g.set(2, 1)).toThrow(RangeError);
  });

  test("a level held across several empty buckets fills each of them", () => {
    const g = new Gauge(buckets, 3);
    g.close(5.5);
    expect(g.means(6)).toEqual([3, 3, 3, 3, 3, 3]); // the last bucket is averaged over the 0.5 s it covers
    expect(g.max(1, 4)).toBe(3);
  });

  test("windows are whole buckets: rates divide by the span actually counted", () => {
    const r = new Recorder(1);
    const node = r.node("n");
    for (let i = 0; i < 10; i++) {
      node.arrive(i + 0.5);
      node.finish(i + 0.5, 0.1, "ok");
    }
    r.close(10);
    expect(node.metrics(0, 10).throughputRps).toBe(1);
    expect(node.metrics(0, 10.5).throughputRps).toBe(1); // 10.5 holds no whole bucket beyond 10
    expect(node.metrics(0.5, 10).throughputRps).toBe(1); // starts at the first whole bucket, 1
    expect(node.metrics(2, 5).throughputRps).toBe(1);
    expect(Number.isNaN(node.metrics(2.2, 2.8).throughputRps)).toBe(true); // no whole bucket
    expect(buckets.range(0.5, 10)).toEqual([1, 10]);
    const g = new Gauge(buckets);
    g.set(0, 2);
    g.close(3);
    expect(g.mean(0.5, 3)).toBe(2);
    expect(Number.isNaN(g.mean(5, 6))).toBe(true); // never carried there
  });

  test("a partial last bucket is averaged over the time covered, and a width like 0.1 terminates", () => {
    const g = new Gauge(buckets);
    g.set(0, 1);
    g.close(2.5);
    expect(g.means(3)).toEqual([1, 1, 1]);
    const fine = new Gauge(new Buckets(0.1));
    for (let k = 0; k < 200; k++) fine.set(k * 0.1 + 0.05, k % 3);
    fine.close(21);
    expect(fine.area).toBeGreaterThan(0);
    const tenth = new Buckets(0.3);
    const h = new Gauge(tenth);
    h.set(9.05, 1);
    h.close(9.35);
    expect(h.area).toBeCloseTo(0.3, 9);
  });

  test("a latency series answers by window from the buckets of the time observations ended", () => {
    const s = new LatencySeries(buckets, indexer);
    for (let i = 0; i < 100; i++) s.add(0.5, 1); // bucket 0: all 1
    for (let i = 0; i < 100; i++) s.add(1.5, 10); // bucket 1: all 10
    expect(s.count).toBe(200);
    expect(s.sum).toBe(1100);
    expect(Math.abs(s.quantile(0.5, 0, 1) - 1)).toBeLessThan(0.01);
    expect(Math.abs(s.quantile(0.5, 1, 2) - 10)).toBeLessThan(0.1);
    expect(Math.abs(s.quantile(0.99, 0, 2) - 10)).toBeLessThan(0.1);
    expect(s.mean(0, 2)).toBe(5.5);
    expect(Number.isNaN(s.mean(5, 6))).toBe(true);
    expect(s.table(3).map((r) => r.count)).toEqual([100, 100, 0]);
  });

  test("series refuse a bad time and a bad bucket width", () => {
    expect(() => new Buckets(0)).toThrow(RangeError);
    expect(() => new Counter(buckets).add(-1)).toThrow(RangeError);
    expect(() => new Counter(buckets).add(Number.NaN)).toThrow(RangeError);
  });
});

/**
 * An M/M/c queue through the real runtime and the probes: what a component does with them. The queue length
 * is the number waiting (a request is in the queue from its arrival until a server takes it).
 */
function runQueue(seed: number, lambda: number, mu: number, servers: number, customers: number) {
  const kernel = new Kernel();
  const recorder = new Recorder(1);
  const probe = recorder.node("server", servers);
  const pool = new Pool(kernel, servers);
  const work = stream(seed, "server", "service");
  const arrivals = stream(seed, "client", "arrivals");
  const front: Node = {
    id: "server",
    index: 0,
    type: "test",
    downstream: [],
    *behavior(): Process {
      const arrivedAt = kernel.now;
      probe.arrive(kernel.now);
      probe.queueLength.set(kernel.now, pool.waiting + (pool.busy >= servers ? 1 : 0));
      yield pool.acquire();
      probe.queueLength.set(kernel.now, pool.waiting);
      probe.busy.set(kernel.now, pool.busy);
      yield hold(work.exponential(mu));
      pool.release();
      probe.busy.set(kernel.now, pool.busy);
      probe.finish(kernel.now, kernel.now - arrivedAt, "ok");
      yield reply("ok");
    },
  };
  spawn(
    kernel,
    (function* (): Process {
      for (let id = 0; id < customers; id++) {
        yield hold(arrivals.exponential(lambda));
        const index = id;
        spawn(
          kernel,
          (function* (): Process {
            const born = kernel.now;
            recorder.logical.offer(born);
            recorder.edge("client", "server").add(born);
            yield call(front, { id: index, key: 0 });
            recorder.logical.finish(kernel.now, kernel.now - born, "ok");
          })(),
        );
      }
    })(),
  );
  kernel.run();
  recorder.close(kernel.now);
  return { recorder, probe, end: kernel.now };
}

/** Erlang C: probability that an arrival waits in M/M/c with offered load a = lambda / mu. */
function erlangC(c: number, a: number): number {
  let term = 1;
  let sum = 1;
  for (let k = 1; k < c; k++) {
    term *= a / k;
    sum += term;
  }
  const last = (term * a) / c / (1 - a / c);
  return last / (sum + last);
}

describe("a recorded M/M/c matches queueing theory (PLAN 9.1: V1 and V2)", () => {
  // 10 fixed seeds x 40 000 customers started empty and drained. The warm-up is not discarded: Little's
  // law needs the run to start and end empty. Pooled means have a standard error near 0.4%, so a 2% bar
  // is about 5 standard errors; p99 and p95 use PLAN 9.1's 10%.
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  const relErr = (got: number, want: number): number => Math.abs(got - want) / want;

  test("M/M/1 at rho 0.5: Little's law is an identity, and L, Lq, W, utilization and percentiles match theory", () => {
    const lambda = 0.5;
    const mu = 1;
    const rho = lambda / mu;
    const runs = SEEDS.map((seed) => runQueue(seed, lambda, mu, 1, 40_000));
    for (const { probe, recorder, end } of runs) {
      // The counters are consistent by construction, so this is exact up to rounding (it catches
      // broken instrumentation, not a wrong model).
      expect(probe.little(end).relativeError).toBeLessThan(1e-9);
      expect(recorder.logical.little(end).relativeError).toBeLessThan(1e-9);
    }
    const whole = (end: number): number => Math.floor(end);
    expect(relErr(mean(runs.map((r) => r.probe.little(r.end).L)), rho / (1 - rho))).toBeLessThan(
      0.02,
    );
    expect(
      relErr(
        mean(runs.map((r) => r.probe.queueLength.mean(0, whole(r.end)))),
        (rho * rho) / (1 - rho),
      ),
    ).toBeLessThan(0.03);
    expect(
      relErr(mean(runs.map((r) => r.probe.latency.mean(0, whole(r.end)))), 1 / (mu - lambda)),
    ).toBeLessThan(0.02);
    expect(
      relErr(mean(runs.map((r) => r.probe.metrics(0, whole(r.end)).utilization)), rho),
    ).toBeLessThan(0.02);
    const p = (field: "latencyP50" | "latencyP95" | "latencyP99"): number =>
      mean(runs.map((r) => r.probe.metrics(0, whole(r.end))[field]));
    expect(relErr(p("latencyP50"), Math.log(2) / (mu - lambda))).toBeLessThan(0.1);
    expect(relErr(p("latencyP95"), Math.log(20) / (mu - lambda))).toBeLessThan(0.1);
    expect(relErr(p("latencyP99"), Math.log(100) / (mu - lambda))).toBeLessThan(0.1);
  });

  test("M/M/4 at rho 0.8: utilization is busy over slots, mean latency follows Erlang C, queue length is Lq", () => {
    const lambda = 3.2;
    const mu = 1;
    const c = 4;
    const runs = SEEDS.map((seed) => runQueue(seed, lambda, mu, c, 40_000));
    const whole = (end: number): number => Math.floor(end);
    expect(
      relErr(
        mean(runs.map((r) => r.probe.metrics(0, whole(r.end)).utilization)),
        lambda / (c * mu),
      ),
    ).toBeLessThan(0.02);
    const wq = erlangC(c, lambda / mu) / (c * mu - lambda);
    expect(
      relErr(mean(runs.map((r) => r.probe.latency.mean(0, whole(r.end)))), wq + 1 / mu),
    ).toBeLessThan(0.03);
    expect(
      relErr(mean(runs.map((r) => r.probe.queueLength.mean(0, whole(r.end)))), lambda * wq),
    ).toBeLessThan(0.05);
    for (const { probe, end } of runs) expect(probe.little(end).relativeError).toBeLessThan(1e-9);
  });

  test("the client's and the node's counts agree, amplification is 1, ratios are in [0, 1]", () => {
    const { recorder, probe, end } = runQueue(3, 0.5, 1, 1, 20_000);
    const to = Math.ceil(end);
    expect(recorder.logical.offered.total).toBe(20_000);
    expect(probe.arrivals.total).toBe(20_000);
    expect(probe.completed.total).toBe(20_000);
    expect(recorder.edge("client", "server").total).toBe(20_000);
    expect(recorder.amplification("server", 0, to)).toBe(1);
    const logical = recorder.logical.metrics(0, to);
    expect(logical.errorRate).toBe(0);
    expect(logical.goodputRps).toBe(logical.offeredRps);
    expect(probe.metrics(0, to).attemptErrorRate).toBe(0);
    expect(probe.metrics(0, to).utilization).toBeGreaterThanOrEqual(0);
    expect(probe.metrics(0, to).utilization).toBeLessThanOrEqual(1);
    expect(probe.inFlight.current).toBe(0); // drained
  });
});

describe("logical accounting (MP 4.5)", () => {
  test("goodput counts only ok, a failed request is an error, shed is a kind of failure, a timeout counts at its deadline", () => {
    const r = new Recorder(1);
    const l = r.logical;
    for (let i = 0; i < 10; i++) l.offer(0.1 * i);
    for (let i = 0; i < 6; i++) l.finish(1.1, 0.2, "ok");
    l.finish(1.2, 0.5, "error");
    l.finish(1.3, 0.01, "shed");
    l.finish(1.4, 2, "deadline"); // censored at the 2 s deadline
    l.finish(1.5, 2, "deadline");
    r.close(2);
    const m = l.metrics(0, 2);
    expect(m.offeredRps).toBe(5);
    expect(m.goodputRps).toBe(3);
    expect(m.errorRate).toBe(0.4);
    expect(l.shed.total).toBe(1);
    expect(m.latencyP99).toBeGreaterThan(1.9); // the deadline, not hidden by the timeout
    expect(l.inFlight.current).toBe(0);
  });

  test("amplification is attempts at a node over logical requests offered, so retries raise it above 1", () => {
    const r = new Recorder(1);
    const node = r.node("db");
    for (let i = 0; i < 10; i++) r.logical.offer(0.5);
    for (let i = 0; i < 25; i++) node.arrive(0.6);
    expect(r.amplification("db", 0, 1)).toBe(2.5);
    expect(Number.isNaN(new Recorder(1).amplification("db", 0, 1))).toBe(true);
  });

  test("a node counts failed attempts by kind; attempt_error_rate is failed over completed", () => {
    const r = new Recorder(1);
    const node = r.node("api");
    const outcomes = ["ok", "ok", "error", "timeout", "rejected"] as const;
    for (let i = 0; i < outcomes.length; i++) node.arrive(0.1);
    for (const outcome of outcomes) node.finish(0.2, 0.1, outcome);
    r.close(1);
    const m = node.metrics(0, 1);
    expect(m.throughputRps).toBe(5);
    expect(m.attemptErrorRate).toBe(0.6);
    expect([node.errors.total, node.timeouts.total, node.rejected.total]).toEqual([1, 1, 1]);
  });
});

describe("guards and edge cases found in review", () => {
  test("a refusal at the door is arrived, completed and rejected, but never in flight", () => {
    const node = new Recorder().node("n", 1);
    node.arrive(1);
    for (let i = 0; i < 5; i++) node.shed(1);
    node.finish(2, 1, "ok");
    node.arrive(2);
    node.finish(3, 1, "ok");
    expect(node.inFlight.max(0, 10)).toBe(1); // the refusals did not raise it
    const m = node.metrics(0, 10);
    expect(node.rejected.total).toBe(5);
    expect(node.arrivals.total).toBe(7);
    expect(node.completed.total).toBe(7);
    expect(m.shedRate).toBeCloseTo(5 / 7, 12);
    expect(m.attemptErrorRate).toBeCloseTo(5 / 7, 12);
    expect(Math.abs(m.latencyP50 - 1) / 1).toBeLessThan(0.01); // the refusals are not in the latency
    expect(node.little(10).relativeError).toBeLessThan(1e-9);
  });

  test("a rejected attempt is completed and failed but not in the node's latency; Little still balances", () => {
    const r = new Recorder(1);
    const node = r.node("api");
    for (let i = 0; i < 120; i++) node.arrive(1);
    for (let i = 0; i < 100; i++) node.finish(1, 0, "rejected");
    for (let i = 0; i < 20; i++) node.finish(1.5, 0.5, "ok");
    r.close(2);
    const m = node.metrics(0, 2);
    expect(m.attemptErrorRate).toBeCloseTo(100 / 120, 12);
    expect(Math.abs(m.latencyP50 - 0.5) / 0.5).toBeLessThan(0.01); // not 0: shedding must not look fast
    expect(node.latency.count).toBe(20);
    expect(node.little(2).relativeError).toBeLessThan(1e-9);
  });

  test("finish without a matching arrive or offer is an error, and little() is NaN while requests are inside", () => {
    const r = new Recorder(1);
    expect(() => r.node("a").finish(1, 0.1, "ok")).toThrow(/without a matching arrive/);
    expect(() => r.logical.finish(1, 0.1, "ok")).toThrow(/without a matching offer/);
    r.node("b").arrive(0.5);
    r.close(1);
    expect(Number.isNaN(r.node("b").little(1).L)).toBe(true);
    r.logical.offer(1);
    expect(Number.isNaN(r.logical.little(1).relativeError)).toBe(true);
  });

  test("a node keeps its slots: asking again with another count is an error, and reading amplification creates nothing", () => {
    const r = new Recorder(1);
    r.logical.offer(0.1);
    expect(r.amplification("db", 0, 1)).toBe(0); // no probe: no attempts reached it
    expect(r.node("db", 4).slots).toBe(4);
    expect(() => r.node("db", 8)).toThrow(RangeError);
    expect(r.node("db").slots).toBe(4);
  });

  test("the record keeps events at exactly the end time and averages the last bucket over the time it covers", () => {
    const r = new Recorder(1);
    const node = r.node("n");
    node.arrive(2.5);
    node.finish(10, 7.5, "ok"); // an event at exactly endTime runs under Kernel.run({ untilTime })
    r.close(10);
    const record = r.record();
    expect(record.buckets).toBe(11);
    const completed = record.counters.find((c) => c.owner === "n" && c.name === "completed");
    expect(completed?.values.reduce((a, b) => a + b, 0)).toBe(node.completed.total);
    const inFlight = record.gauges.find((g) => g.owner === "n" && g.name === "in_flight");
    expect(inFlight?.mean.slice(0, 4)).toEqual([0, 0, 0.5, 1]);
    const partial = new Recorder(1);
    partial.node("p").arrive(0);
    partial.close(2.5);
    expect(
      partial.record().gauges.find((g) => g.owner === "p" && g.name === "in_flight")?.mean,
    ).toEqual([1, 1, 1]);
  });

  test("histogram worst case: a value on a bucket edge and the one just below the next edge", () => {
    const h = new LogHistogram(new BucketIndexer());
    const edge = 1.5; // mantissa starts a bucket
    const below = 1.5 + 1 / 128 - 1e-12; // the top of that bucket
    h.add(edge);
    expect(Math.abs(h.quantile(1) - edge) / edge).toBeLessThan(0.004);
    const g = new LogHistogram(new BucketIndexer());
    g.add(below);
    expect(Math.abs(g.quantile(1) - below) / below).toBeLessThan(0.004);
    for (let e = -300; e <= 300; e += 7) {
      const x = 2 ** e;
      const single = new LogHistogram(new BucketIndexer());
      single.add(x);
      expect(Math.abs(single.quantile(1) - x) / x).toBeLessThan(0.004);
    }
  });

  test("merge keeps zeros, and the node's utilization divides by its slots", () => {
    const indexer2 = new BucketIndexer();
    const a = new LogHistogram(indexer2);
    const b = new LogHistogram(indexer2);
    for (let i = 0; i < 3; i++) a.add(0);
    b.add(4);
    a.merge(b);
    expect(a.count).toBe(4);
    expect(a.quantile(0.5)).toBe(0);
    const r = new Recorder(1);
    const node = r.node("pool", 4);
    node.busy.set(0, 2);
    r.close(2);
    expect(node.metrics(0, 2).utilization).toBe(0.5);
  });
});

describe("the record", () => {
  test("is plain data in creation order, survives structuredClone, and needs close() first", () => {
    const { recorder, end } = runQueue(1, 0.5, 1, 1, 2000);
    const record = recorder.record();
    expect(structuredClone(record)).toEqual(record);
    expect(record.bucketSeconds).toBe(1);
    expect(record.buckets).toBe(Math.ceil(end));
    expect(record.counters[0]).toMatchObject({ owner: "logical", name: "offered" });
    const arrivals = record.counters.find((c) => c.owner === "server" && c.name === "arrivals");
    expect(arrivals?.values.reduce((a, b) => a + b, 0)).toBe(2000);
    expect(record.gauges.find((g) => g.owner === "server" && g.name === "busy")?.mean).toHaveLength(
      record.buckets,
    );
    expect(() => new Recorder(1).record()).toThrow(/close/);
  });

  test("the same run gives the same record, a different seed a different one", () => {
    const a = runQueue(4, 0.5, 1, 1, 3000).recorder.record();
    const b = runQueue(4, 0.5, 1, 1, 3000).recorder.record();
    const c = runQueue(5, 0.5, 1, 1, 3000).recorder.record();
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  test("node probes check their slots, and the same id returns the same probe", () => {
    const r = new Recorder(1);
    expect(() => r.node("x", 0)).toThrow(RangeError);
    expect(r.node("y", 2)).toBe(r.node("y"));
  });
});
