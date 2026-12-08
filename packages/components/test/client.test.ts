import { describe, expect, test, vi } from "vitest";
import {
  hold,
  Kernel,
  Network,
  Registry,
  reply,
  type ComponentModule,
  type Request,
  type Traffic,
} from "@sdsim/engine";
import { apiServer, client, service } from "../src/index.ts";
import { answers as answersModule, missNode, relErr } from "./harness.ts";

vi.setConfig({ testTimeout: 60_000 });

// The `client` component, run through Registry and Network against what its model says: Poisson arrivals,
// a piecewise-constant rate, a read/write mix, Zipf keys, a per-attempt timeout with censored latency.
// The title of each describe block is an evidence id of the descriptor.

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** A test double that records every request it receives and answers `ok` at once. */
function sink(seen: Request[]): ComponentModule {
  return {
    descriptor: { ...missNode.descriptor, id: "sink" },
    create: () =>
      function* (request) {
        seen.push(request);
        yield reply("ok");
      },
  };
}

interface Run {
  network: Network;
  kernel: Kernel;
  seen: Request[];
}

function run(options: {
  traffic: Traffic;
  seed: number;
  until: number;
  nodes?: Array<{ id: string; type: string; params?: Record<string, number | string> }>;
  edges?: Array<[string, string]>;
  clientParams?: Record<string, number>;
}): Run {
  const registry = new Registry();
  const seen: Request[] = [];
  for (const module of [client, service, apiServer, sink(seen)]) registry.register(module);
  const kernel = new Kernel();
  const network = new Network(kernel, registry, options.seed, { traffic: options.traffic });
  network.add("users", "client", options.clientParams);
  for (const node of options.nodes ?? [{ id: "sink", type: "sink" }]) {
    network.add(node.id, node.type, node.params);
  }
  for (const [from, to] of options.edges ?? [["users", "sink"]]) network.connect(from, to);
  kernel.run({ untilTime: options.until });
  network.recorder.close(options.until);
  return { network, kernel, seen };
}

describe("V1.client.poisson", () => {
  test("a constant rate gives lambda T arrivals, and one-second counts have variance equal to the mean", () => {
    let total = 0;
    let dispersionSum = 0;
    for (const seed of SEEDS) {
      const { network } = run({ traffic: { schedule: [{ at_s: 0, rate: 50 }] }, seed, until: 400 });
      const offered = network.recorder.logical.offered;
      total += offered.sum(0, 400);
      const counts = Array.from({ length: 400 }, (_, t) => offered.sum(t, t + 1));
      const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
      dispersionSum +=
        counts.reduce((a, c) => a + (c - mean) * (c - mean), 0) / (counts.length - 1) / mean;
    }
    expect(relErr(total / SEEDS.length, 50 * 400)).toBeLessThan(0.01);
    // index of dispersion 1 for Poisson (SE of the pooled estimate is about 2%)
    expect(Math.abs(dispersionSum / SEEDS.length - 1)).toBeLessThan(0.08);
  });

  test("the arrivals are open loop: an overloaded server does not slow them down", () => {
    let late = 0;
    let queue = 0;
    for (const seed of SEEDS) {
      const { network } = run({
        traffic: { schedule: [{ at_s: 0, rate: 2 }] },
        seed,
        until: 600,
        nodes: [{ id: "s", type: "service", params: { service_ms: 1000 } }],
        edges: [["users", "s"]],
        clientParams: { timeout_ms: 30_000 },
      });
      late += network.recorder.logical.offered.sum(300, 600);
      queue += network.recorder.node("s").queueLength.max(0, 600);
    }
    // 2 rps in the second half as in the first, while the queue grows by about 1 per second
    expect(relErr(late / SEEDS.length / 300, 2)).toBeLessThan(0.05);
    expect(queue / SEEDS.length).toBeGreaterThan(300);
  });
});

describe("V1.client.schedule", () => {
  test("rates change at the steps and are zero before the first and after a zero step", () => {
    const schedule = [
      { at_s: 10, rate: 20 },
      { at_s: 110, rate: 80 },
      { at_s: 210, rate: 0 },
    ];
    const sums = [0, 0, 0, 0];
    for (const seed of SEEDS) {
      const { network } = run({ traffic: { schedule }, seed, until: 300 });
      const offered = network.recorder.logical.offered;
      sums[0] = (sums[0] as number) + offered.sum(0, 10);
      sums[1] = (sums[1] as number) + offered.sum(10, 110);
      sums[2] = (sums[2] as number) + offered.sum(110, 210);
      sums[3] = (sums[3] as number) + offered.sum(210, 300);
    }
    const mean = sums.map((x) => x / SEEDS.length);
    expect(mean[0]).toBe(0);
    expect(relErr(mean[1] as number, 2000)).toBeLessThan(0.02);
    expect(relErr(mean[2] as number, 8000)).toBeLessThan(0.02);
    expect(mean[3]).toBe(0);
  });

  test("a low rate does not delay the first arrival after a step up: the gap is redrawn at the step", () => {
    // 0.05 rps then 200 rps at t = 100: a gap drawn at the old rate would carry about 20 s across the step
    let inWindow = 0;
    for (const seed of SEEDS) {
      const { network } = run({
        traffic: {
          schedule: [
            { at_s: 0, rate: 0.05 },
            { at_s: 100, rate: 200 },
          ],
        },
        seed,
        until: 102,
      });
      inWindow += network.recorder.logical.offered.sum(100, 102);
    }
    expect(relErr(inWindow / SEEDS.length, 400)).toBeLessThan(0.03);
  });

  test("a step at time 0 starts at once, and a rate that stays on goes on until the run ends", () => {
    const { network } = run({
      traffic: {
        schedule: [
          { at_s: 0, rate: 5 },
          { at_s: 50, rate: 10 },
        ],
      },
      seed: 3,
      until: 200,
    });
    const offered = network.recorder.logical.offered;
    expect(relErr(offered.sum(0, 50), 250)).toBeLessThan(0.2);
    expect(relErr(offered.sum(50, 200), 1500)).toBeLessThan(0.08);
  });

  test("an empty schedule offers nothing", () => {
    const { network } = run({ traffic: { schedule: [] }, seed: 1, until: 100 });
    expect(network.recorder.logical.offered.total).toBe(0);
  });
});

describe("V1.client.read-share", () => {
  test("the share of reads follows traffic.read_share", () => {
    const { seen } = run({
      traffic: { schedule: [{ at_s: 0, rate: 200 }], read_share: 0.7 },
      seed: 1,
      until: 200,
    });
    const reads = seen.filter((r) => r.write !== true).length;
    // 40000 requests: the standard error of the share is 0.0023
    expect(Math.abs(reads / seen.length - 0.7)).toBeLessThan(0.01);
  });

  test("read_share 1 (the default) is all reads and 0 is all writes", () => {
    const all = (read_share?: number): Request[] =>
      run({
        traffic: {
          schedule: [{ at_s: 0, rate: 50 }],
          ...(read_share === undefined ? {} : { read_share }),
        },
        seed: 2,
        until: 20,
      }).seen;
    expect(all().every((r) => r.write === false)).toBe(true);
    expect(all(0).every((r) => r.write === true)).toBe(true);
  });
});

describe("V1.client.zipf", () => {
  test("keys follow the Zipf law: chi-square over 100 keys at skew 1.2", () => {
    const keys = 100;
    const skew = 1.2;
    const { seen } = run({
      traffic: { schedule: [{ at_s: 0, rate: 500 }], keys, skew },
      seed: 1,
      until: 400,
    });
    const counts = new Array<number>(keys).fill(0);
    for (const r of seen) counts[r.key] = (counts[r.key] as number) + 1;
    let weightSum = 0;
    for (let i = 1; i <= keys; i++) weightSum += 1 / i ** skew;
    let chi2 = 0;
    for (let i = 0; i < keys; i++) {
      const expected = (seen.length * (1 / (i + 1) ** skew)) / weightSum;
      chi2 += ((counts[i] as number) - expected) ** 2 / expected;
    }
    // 99 degrees of freedom: the 99.9% point is 148
    expect(chi2).toBeLessThan(148);
    // the hottest key is key 0
    expect(counts.indexOf(Math.max(...counts))).toBe(0);
  });

  test("skew 0 is uniform, and one key is always key 0", () => {
    const uniform = run({
      traffic: { schedule: [{ at_s: 0, rate: 500 }], keys: 10, skew: 0 },
      seed: 4,
      until: 200,
    }).seen;
    const counts = new Array<number>(10).fill(0);
    for (const r of uniform) counts[r.key] = (counts[r.key] as number) + 1;
    for (const c of counts) expect(relErr(c, uniform.length / 10)).toBeLessThan(0.04);
    const single = run({
      traffic: { schedule: [{ at_s: 0, rate: 50 }], keys: 1, skew: 2 },
      seed: 4,
      until: 20,
    }).seen;
    expect(single.every((r) => r.key === 0)).toBe(true);
  });

  test("the key stream does not depend on the arrival times (a separate stream)", () => {
    const keysOf = (rate: number): number[] =>
      run({
        traffic: { schedule: [{ at_s: 0, rate }], keys: 1000, skew: 1 },
        seed: 9,
        until: 100,
      })
        .seen.slice(0, 50)
        .map((r) => r.key);
    expect(keysOf(10)).toEqual(keysOf(30));
  });
});

describe("V1.client.timeout-censoring", () => {
  // client -> M/M/1 (mu 1, lambda 0.5): sojourn W ~ Exp(0.5). With a 2 s timeout:
  // goodput share P(W <= 2) = 1 - e^-1, mean logical latency E[min(W, 2)] = (1 - e^-1) / 0.5,
  // and the work of a request that timed out goes on in the node (nothing is cancelled).
  const results = SEEDS.map((seed) =>
    run({
      traffic: { schedule: [{ at_s: 0, rate: 0.5 }] },
      seed,
      until: 20_000,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000 } }],
      edges: [["users", "s"]],
      clientParams: { timeout_ms: 2000 },
    }),
  );

  test("the share answered in time is P(W <= T) and the mean latency is E[min(W, T)]", () => {
    const pooled = (f: (r: Run) => number): number =>
      results.reduce((a, r) => a + f(r), 0) / results.length;
    const share = pooled((r) => {
      const l = r.network.recorder.logical;
      return l.goodput.sum(0, 19_990) / (l.goodput.sum(0, 19_990) + l.failed.sum(0, 19_990));
    });
    expect(relErr(share, 1 - Math.exp(-1))).toBeLessThan(0.02);
    const metrics = results[0]?.network.recorder.logical.metrics(1000, 19_000);
    expect(relErr(metrics?.errorRate ?? 0, Math.exp(-1))).toBeLessThan(0.05);
  });

  test("the mean logical latency is E[min(W, T)] and the mean number in flight is lambda times it", () => {
    const want = (1 - Math.exp(-1)) / 0.5; // 1.264 s
    let sum = 0;
    let count = 0;
    let inFlight = 0;
    for (const r of results) {
      const l = r.network.recorder.logical;
      sum += l.latency.sum;
      count += l.latency.count;
      inFlight += l.inFlight.mean(1000, 19_000);
    }
    expect(relErr(sum / count, want)).toBeLessThan(0.02);
    expect(relErr(inFlight / results.length, 0.5 * want)).toBeLessThan(0.03);
  });

  test("a timed-out request counts at its deadline: p99 is the timeout, p50 is the median of W", () => {
    const m = results[0]?.network.recorder.logical.metrics(1000, 19_000);
    expect(relErr(m?.latencyP99 ?? 0, 2)).toBeLessThan(0.02);
    expect(relErr(m?.latencyP50 ?? 0, Math.LN2 / 0.5)).toBeLessThan(0.05);
  });

  test("the node still serves every request, timed out or not", () => {
    const r = results[0] as Run;
    const arrivals = r.network.recorder.node("s").arrivals.total;
    expect(arrivals).toBe(r.network.recorder.logical.offered.total);
    // utilization is lambda / mu = 0.5, not lower because clients gave up
    expect(
      relErr(r.network.recorder.node("s").metrics(1000, 19_000).utilization, 0.5),
    ).toBeLessThan(0.05);
  });
});

describe("what the latency alone does not tell", () => {
  const withTimeout = (timeout_ms: number) =>
    run({
      traffic: { schedule: [{ at_s: 0, rate: 0.5 }] },
      seed: 2,
      until: 10_000,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000 } }],
      edges: [["users", "s"]],
      clientParams: { timeout_ms },
    }).network.recorder.logical.metrics(500, 9500);

  test("a shorter timeout lowers p99 (it is capped at the timeout) and raises the error rate", () => {
    const long = withTimeout(2000);
    const short = withTimeout(100);
    expect(short.latencyP99).toBeLessThan(long.latencyP99 / 10);
    expect(short.errorRate).toBeGreaterThan(long.errorRate + 0.3);
  });

  test("a request shed at the door ends at once and enters the logical latency near 0 s (MP 4.5: all logical requests)", () => {
    const { network } = run({
      traffic: { schedule: [{ at_s: 0, rate: 30 }] },
      seed: 1,
      until: 300,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000, queue_limit: 5 } }],
      edges: [["users", "s"]],
    });
    const l = network.recorder.logical;
    const m = l.metrics(10, 290);
    expect(m.errorRate).toBeGreaterThan(0.9);
    expect(m.latencyP50).toBeLessThan(0.01); // most requests were refused at once
    // the node's own latency leaves refused attempts out, so it is not near 0
    expect(network.recorder.node("s").metrics(10, 290).latencyP50).toBeGreaterThan(1);
    expect(l.shed.total).toBe(network.recorder.node("s").rejected.total);
  });
});

describe("outcomes the client sees", () => {
  const failing = (outcome: "error" | "miss"): Run => {
    const registry = new Registry();
    registry.register(client);
    registry.register(answersModule("answers", outcome));
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1, {
      traffic: { schedule: [{ at_s: 0, rate: 20 }] },
    });
    network.add("users", "client");
    network.add("a", "answers");
    network.connect("users", "a");
    kernel.run({ untilTime: 100 });
    return { network, kernel, seen: [] };
  };

  test.each(["error", "miss"] as const)(
    "a %s is a failure, not a shed and not goodput",
    (outcome) => {
      const l = failing(outcome).network.recorder.logical;
      expect(l.offered.total).toBeGreaterThan(1500);
      expect(l.goodput.total).toBe(0);
      expect(l.shed.total).toBe(0);
      expect(l.failed.total).toBeGreaterThan(1500);
    },
  );
});

describe("the deadline is a hard edge", () => {
  test("an answer at exactly the timeout is late: every request ends at its deadline", () => {
    const slowExact: ComponentModule = {
      descriptor: { ...missNode.descriptor, id: "slow-exact" },
      create: () =>
        function* () {
          yield hold(2);
          yield reply("ok");
        },
    };
    const registry = new Registry();
    registry.register(client);
    registry.register(slowExact);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1, {
      traffic: { schedule: [{ at_s: 0, rate: 20 }] },
    });
    network.add("users", "client", { timeout_ms: 2000 });
    network.add("s", "slow-exact");
    network.connect("users", "s");
    kernel.run({ untilTime: 100 });
    const l = network.recorder.logical;
    expect(l.goodput.total).toBe(0);
    expect(l.failed.total).toBeGreaterThan(1500);
    expect(l.latency.quantile(0.5, 0, 100)).toBeCloseTo(2, 1);
  });
});

describe("a client without somewhere to send", () => {
  test("every request fails at once", () => {
    const { network } = run({
      traffic: { schedule: [{ at_s: 0, rate: 10 }] },
      seed: 1,
      until: 10,
      nodes: [],
      edges: [],
    });
    const l = network.recorder.logical;
    expect(l.offered.total).toBeGreaterThan(50);
    expect(l.failed.total).toBe(l.offered.total);
    expect(l.goodput.total).toBe(0);
  });

  test("a rejection at the first node is shed for the client; an error is a failure", () => {
    const { network } = run({
      traffic: { schedule: [{ at_s: 0, rate: 20 }] },
      seed: 1,
      until: 100,
      nodes: [{ id: "s", type: "service", params: { service_ms: 5000, queue_limit: 0 } }],
      edges: [["users", "s"]],
    });
    const l = network.recorder.logical;
    expect(l.shed.total).toBeGreaterThan(1000);
    expect(l.shed.total).toBeLessThanOrEqual(l.failed.total);
  });
});

describe("determinism of the client", () => {
  test("golden hash: a client with a schedule, keys and a timeout keeps its event log", () => {
    const { kernel } = run({
      traffic: {
        schedule: [
          { at_s: 0, rate: 10 },
          { at_s: 20, rate: 40 },
        ],
        read_share: 0.8,
        keys: 500,
        skew: 1,
      },
      seed: 5,
      until: 60,
      nodes: [
        { id: "app", type: "api-server", params: { instances: 1, threads: 2, service_ms: 20 } },
        { id: "db", type: "service", params: { servers: 2, service_ms: 30 } },
      ],
      edges: [
        ["users", "app"],
        ["app", "db"],
      ],
      clientParams: { timeout_ms: 500 },
    });
    expect(kernel.logHash).toBe("7d134cc5");
  });
});
