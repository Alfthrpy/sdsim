import { describe, expect, test } from "vitest";
import {
  BucketIndexer,
  Buckets,
  call,
  Counter,
  Gauge,
  hold,
  Kernel,
  LatencySeries,
  LogHistogram,
  Pool,
  Recorder,
  reply,
  spawn,
  stream,
  type Node,
  type Process,
} from "../src/index.ts";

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
    expect(g.means(6)).toEqual([3, 3, 3, 3, 3, 1.5]);
    expect(g.max(1, 4)).toBe(3);
  });

  test("a latency series answers by window from the buckets of the time observations ended", () => {
    const s = new LatencySeries(buckets, indexer);
    for (let i = 0; i < 100; i++) s.add(0.5, 1); // bucket 0: all 1
    for (let i = 0; i < 100; i++) s.add(1.5, 10); // bucket 1: all 10
    expect(s.count).toBe(200);
    expect(s.sum).toBe(1100);
    expect(s.countIn(0, 1)).toBe(100);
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

/** M/M/1 through the real runtime and the recorder: what a component does with the probes. */
function runMM1(seed: number, lambda: number, mu: number, customers: number) {
  const kernel = new Kernel();
  const recorder = new Recorder(1);
  const probe = recorder.node("server", 1);
  const server = new Pool(kernel, 1);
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
      probe.queueLength.set(kernel.now, server.waiting + (server.busy >= 1 ? 1 : 0));
      yield server.acquire();
      probe.queueLength.set(kernel.now, server.waiting);
      probe.busy.set(kernel.now, server.busy);
      yield hold(work.exponential(mu));
      server.release();
      probe.busy.set(kernel.now, server.busy);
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

describe("a recorded M/M/1 matches queueing theory (PLAN 9.1: V1 and V2)", () => {
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const LAMBDA = 0.5;
  const MU = 1; // rho 0.5

  test("Little's law within 2% at the node and for the client; utilization is rho; mean latency is 1/(mu - lambda)", () => {
    let latency = 0;
    let utilization = 0;
    for (const seed of SEEDS) {
      const { recorder, probe, end } = runMM1(seed, LAMBDA, MU, 40_000);
      expect(probe.little(end).relativeError, `node, seed ${seed}`).toBeLessThan(0.02);
      expect(recorder.logical.little(end).relativeError, `client, seed ${seed}`).toBeLessThan(0.02);
      const m = probe.metrics(0, Math.floor(end));
      latency += probe.latency.mean(0, Math.floor(end));
      utilization += m.utilization;
    }
    latency /= SEEDS.length;
    utilization /= SEEDS.length;
    expect(Math.abs(latency - 1 / (MU - LAMBDA)) / 2).toBeLessThan(0.02); // pooled mean, 2% bar
    expect(Math.abs(utilization - LAMBDA / MU) / 0.5).toBeLessThan(0.02);
  });

  test("p99 of the node's latency is ln(100) / (mu - lambda) within 10%", () => {
    const p99s = SEEDS.map((seed) => {
      const { probe, end } = runMM1(seed, LAMBDA, MU, 40_000);
      return probe.metrics(0, Math.floor(end)).latencyP99;
    });
    const mean = p99s.reduce((a, b) => a + b, 0) / p99s.length;
    expect(
      Math.abs(mean - Math.log(100) / (MU - LAMBDA)) / (Math.log(100) / (MU - LAMBDA)),
    ).toBeLessThan(0.1);
  });

  test("the client's and the node's counts agree, amplification is 1, ratios are in [0, 1]", () => {
    const { recorder, probe, end } = runMM1(3, LAMBDA, MU, 20_000);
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

describe("the record", () => {
  test("is plain data in creation order, survives structuredClone, and needs close() first", () => {
    const { recorder, end } = runMM1(1, 0.5, 1, 2000);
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
    const a = runMM1(4, 0.5, 1, 3000).recorder.record();
    const b = runMM1(4, 0.5, 1, 3000).recorder.record();
    const c = runMM1(5, 0.5, 1, 3000).recorder.record();
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  test("node probes check their slots, and the same id returns the same probe", () => {
    const r = new Recorder(1);
    expect(() => r.node("x", 0)).toThrow(RangeError);
    expect(r.node("y", 2)).toBe(r.node("y"));
  });
});
