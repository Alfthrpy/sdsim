import { describe, expect, test, vi } from "vitest";
import { answers, erlangB, erlangC, measure, missNode, relErr, type Measured } from "./harness.ts";

vi.setConfig({ testTimeout: 60_000 });

// The `service` and `api-server` components, built through the registry and Network, against queueing
// theory (PLAN 9.1: mean within 5%, tails and Erlang C within 10%; ours is tighter on the pooled mean).
// The title of each describe block is the evidence id the descriptors cite, so a rename here must follow in
// the descriptor (checked in descriptors.test.ts).

/** Pooled mean within `pooled` and every seed within `perSeed` of `want`. */
function expectMean(m: Measured, want: number, pooled = 0.02, perSeed = 0.05): void {
  expect(relErr(m.mean, want)).toBeLessThan(pooled);
  for (const seedMean of m.perSeed) expect(relErr(seedMean, want)).toBeLessThan(perSeed);
}

describe("V1.service.mmc", () => {
  test("M/M/4 at rho 0.8 (Erlang C): service with 4 servers", () => {
    // mean service 1 s, lambda 3.2: W = C(4, 3.2) / (4 - 3.2) + 1
    const m = measure({
      lambda: 3.2,
      nodes: [{ id: "s", type: "service", params: { servers: 4, service_ms: 1000 } }],
      target: "s",
    });
    expectMean(m, erlangC(4, 3.2) / (4 - 3.2) + 1, 0.02, 0.1);
    expect(m.leaks).toEqual([]);
  });

  test("M/M/1 at rho 0.5: mean 2 s and p99 ln(100) / (mu - lambda) within 10%", () => {
    const m = measure({
      lambda: 0.5,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000 } }],
      target: "s",
    });
    expectMean(m, 2);
    expect(relErr(m.p99, Math.log(100) / 0.5)).toBeLessThan(0.1);
  });

  test("the node's own metrics agree: utilization lambda / (c mu), queue length Lq, Little's law", () => {
    const m = measure({
      lambda: 0.5,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000 } }],
      target: "s",
      seeds: [1],
    });
    const probe = m.probes.get("s");
    if (probe === undefined) throw new Error("no probe");
    const from = 1000;
    const to = Math.floor(m.endTime) - 1000;
    const stats = probe.metrics(from, to);
    expect(relErr(stats.utilization, 0.5)).toBeLessThan(0.05);
    // Lq = rho^2 / (1 - rho) = 0.5
    expect(relErr(stats.queueLengthMean, 0.5)).toBeLessThan(0.1);
    // L = lambda W = 1
    expect(relErr(stats.inFlightMean, 1)).toBeLessThan(0.05);
    expect(probe.little(m.endTime).relativeError).toBeLessThan(0.02);
  });
});

describe("V1.service.mg1", () => {
  // Pollaczek-Khinchine: W = S + rho S (1 + cv^2) / (2 (1 - rho)), here S = 1 s, rho 0.5.
  test.each([
    [0.5, 1.625],
    [1, 2],
    [2, 3.5],
  ])("M/G/1 with service cv %f: W = %f s", (cv, want) => {
    const m = measure({
      lambda: 0.5,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000, service_cv: cv } }],
      target: "s",
    });
    // At cv 2 the mean of one seed is much noisier (the variance of the waiting time grows with E[S^3]), so
    // that case allows 3% on the pool and 20% per seed; the other cases keep 2% and 10%.
    expectMean(m, want, cv === 2 ? 0.03 : 0.02, cv === 2 ? 0.2 : 0.1);
  });
});

describe("V1.service.mm1k", () => {
  test("M/M/1/K: the share of arrivals turned away is (1 - rho) rho^K / (1 - rho^(K+1))", () => {
    // rho 0.9, at most K = 5 in the node (1 in service + queue_limit 4)
    const rho = 0.9;
    const k = 5;
    const want = ((1 - rho) * rho ** k) / (1 - rho ** (k + 1));
    const m = measure({
      lambda: rho,
      nodes: [
        {
          id: "s",
          type: "service",
          params: { service_ms: 1000, queue_limit: k - 1 },
        },
      ],
      target: "s",
    });
    const share = (m.rejected["s"] as number) / (m.arrivals["s"] as number);
    expect(relErr(share, want)).toBeLessThan(0.03);
    // every turned-away request was answered `rejected` to its caller
    expect(m.outcomes["rejected"]).toBe(m.rejected["s"]);
    expect(m.leaks).toEqual([]);
  });
});

describe("V1.service.mm1k (several servers)", () => {
  test("M/M/2/5 (2 servers, queue_limit 3, lambda 3): blocking is P_5 of the birth-death chain", () => {
    // states 0..5 with weights a^n / n! up to 2, then (a^2 / 2) (a / 2)^(n - 2), a = 3
    const a = 3;
    const weights = [1, a, (a * a) / 2];
    for (let n = 3; n <= 5; n++) weights.push(((weights[n - 1] as number) * a) / 2);
    const want = (weights[5] as number) / weights.reduce((x, y) => x + y, 0);
    const m = measure({
      lambda: a,
      nodes: [
        { id: "s", type: "service", params: { servers: 2, service_ms: 1000, queue_limit: 3 } },
      ],
      target: "s",
    });
    const share = (m.rejected["s"] as number) / (m.arrivals["s"] as number);
    expect(relErr(share, want)).toBeLessThan(0.03);
    // a refusal at the door is never counted as inside the node
    expect(m.probes.get("s")?.inFlight.max(0, Math.ceil(m.endTime) + 1)).toBeLessThanOrEqual(5);
  });
});

describe("V1.service.erlang-b", () => {
  test("M/M/c/c (no waiting room): blocking is the Erlang B formula", () => {
    const servers = 5;
    const offered = 4;
    const m = measure({
      lambda: offered,
      nodes: [{ id: "s", type: "service", params: { servers, service_ms: 1000, queue_limit: 0 } }],
      target: "s",
    });
    const share = (m.rejected["s"] as number) / (m.arrivals["s"] as number);
    expect(relErr(share, erlangB(servers, offered))).toBeLessThan(0.03);
  });
});

describe("V1.service.lifo", () => {
  test("LIFO changes the tail, not the mean: M/M/1 at rho 0.5 has mean 2 s either way", () => {
    const run = (discipline: string): Measured =>
      measure({
        lambda: 0.5,
        nodes: [{ id: "s", type: "service", params: { service_ms: 1000, discipline } }],
        target: "s",
      });
    const fifo = run("fifo");
    const lifo = run("lifo");
    expectMean(fifo, 2);
    // A work-conserving discipline that does not look at the service time keeps the mean (Little's law).
    expectMean(lifo, 2);
    // FIFO p99 is ln(100) / 0.5 = 9.2 s; LIFO has a clearly longer tail.
    expect(relErr(fifo.p99, Math.log(100) / 0.5)).toBeLessThan(0.1);
    expect(lifo.p99).toBeGreaterThan(fifo.p99 * 1.3);
  });
});

describe("V1.api-server.mmc", () => {
  test("2 instances x 2 threads is one pool of 4 slots: M/M/4 at rho 0.8", () => {
    const m = measure({
      lambda: 3.2,
      nodes: [
        { id: "a", type: "api-server", params: { instances: 2, threads: 2, service_ms: 1000 } },
      ],
      target: "a",
    });
    expectMean(m, erlangC(4, 3.2) / (4 - 3.2) + 1, 0.02, 0.1);
  });
});

describe("V1.api-server.sync-holding", () => {
  test("a thread is held while the call is out: M/G/1 with S = Exp(0.5 s) + Exp(0.5 s)", () => {
    // E[S] = 1, E[S^2] = 1.5, lambda 0.5: Wq = 0.75, W = 1.75. The db never queues (1024 servers).
    const m = measure({
      lambda: 0.5,
      nodes: [
        { id: "a", type: "api-server", params: { threads: 1, service_ms: 500 } },
        { id: "d", type: "service", params: { servers: 1024, service_ms: 500 } },
      ],
      edges: [["a", "d"]],
      target: "a",
    });
    expectMean(m, 1.75);
    const probe = m.probes.get("a");
    if (probe === undefined) throw new Error("no probe");
    // the thread's busy time includes the wait for the db: utilization = lambda E[S] = 0.5
    expect(relErr(probe.metrics(1000, Math.floor(m.endTime) - 1000).utilization, 0.5)).toBeLessThan(
      0.05,
    );
  });
});

describe("V1.api-server.until-answer", () => {
  const params = { instances: 1, threads: 1024, service_ms: 500 };

  test("a miss goes on to the next edge: Jackson tandem delay, fixed 0.2 s, M/M/1", () => {
    // 0.5 (api-server, never queues) + 0.2 (the miss node) + 2 (M/M/1 at rho 0.5)
    const m = measure({
      lambda: 0.5,
      nodes: [
        { id: "a", type: "api-server", params },
        { id: "c", type: "always-miss" },
        { id: "d", type: "service", params: { service_ms: 1000 } },
      ],
      edges: [
        ["a", "c"],
        ["a", "d"],
      ],
      target: "a",
      extra: [missNode],
    });
    expectMean(m, 2.7);
    // every request went on to the second edge (the miss node is a test double and records nothing)
    expect(m.arrivals["d"]).toBe(m.arrivals["a"]);
  });

  test("an ok from the first edge ends the walk: the second edge is never called", () => {
    const m = measure({
      lambda: 1,
      nodes: [
        { id: "a", type: "api-server", params },
        { id: "c", type: "fast-ok" },
        { id: "d", type: "service" },
      ],
      edges: [
        ["a", "c"],
        ["a", "d"],
      ],
      target: "a",
      extra: [answers("fast-ok", "ok")],
      customers: 2000,
      warmup: 0,
      seeds: [1],
    });
    expect(m.arrivals["d"]).toBe(0);
    expect(m.outcomes).toEqual({ ok: 2000 });
  });

  test("an error from the first edge fails the request at once, with no fallback to the next", () => {
    const m = measure({
      lambda: 1,
      nodes: [
        { id: "a", type: "api-server", params },
        { id: "c", type: "broken" },
        { id: "d", type: "service" },
      ],
      edges: [
        ["a", "c"],
        ["a", "d"],
      ],
      target: "a",
      extra: [answers("broken", "error")],
      customers: 2000,
      warmup: 0,
      seeds: [1],
    });
    expect(m.arrivals["d"]).toBe(0);
    expect(m.outcomes).toEqual({ error: 2000 });
    expect(m.probes.get("a")?.errors.sum(0, Math.ceil(m.endTime) + 1)).toBe(2000);
  });

  test("every edge missing is an error (nobody had the answer)", () => {
    const m = measure({
      lambda: 1,
      nodes: [
        { id: "a", type: "api-server", params },
        { id: "c", type: "always-miss" },
      ],
      edges: [["a", "c"]],
      target: "a",
      extra: [missNode],
      customers: 500,
      warmup: 0,
      seeds: [1],
    });
    expect(m.outcomes).toEqual({ error: 500 });
  });
});

describe("V1.api-server.fan-out", () => {
  test.each([1, 2, 3, 5])(
    "fan-out to %i nodes takes the slowest: E[max of k Exp(1)] = H_k",
    (k) => {
      const nodes = [
        {
          id: "a",
          type: "api-server",
          params: { threads: 1024, service_ms: 0.01, downstream: "fan-out" },
        },
      ];
      const edges: Array<[string, string]> = [];
      for (let i = 0; i < k; i++) {
        nodes.push({
          id: `d${i}`,
          type: "service",
          params: { servers: 1024, service_ms: 1000 },
        } as never);
        edges.push(["a", `d${i}`]);
      }
      let harmonic = 0;
      for (let i = 1; i <= k; i++) harmonic += 1 / i;
      const m = measure({ lambda: 0.5, nodes, edges, target: "a" });
      expectMean(m, harmonic + 0.00001, 0.02, 0.05);
      // every downstream node saw every request
      for (let i = 0; i < k; i++) expect(m.arrivals[`d${i}`]).toBe(m.arrivals["a"]);
    },
  );

  test("one failing branch fails the whole request", () => {
    const m = measure({
      lambda: 1,
      nodes: [
        { id: "a", type: "api-server", params: { threads: 64, downstream: "fan-out" } },
        { id: "d1", type: "service" },
        { id: "d2", type: "broken" },
      ],
      edges: [
        ["a", "d1"],
        ["a", "d2"],
      ],
      target: "a",
      extra: [answers("broken", "error")],
      customers: 500,
      warmup: 0,
      seeds: [1],
    });
    expect(m.outcomes).toEqual({ error: 500 });
  });
});

describe("a node that rejects and a run that repeats", () => {
  test("a full queue answers `rejected` and leaves the node's latency alone", () => {
    const m = measure({
      lambda: 5,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000, queue_limit: 0 } }],
      target: "s",
      customers: 3000,
      warmup: 0,
      seeds: [1],
    });
    const probe = m.probes.get("s");
    expect((m.outcomes["rejected"] ?? 0) + (m.outcomes["ok"] ?? 0)).toBe(3000);
    expect(m.outcomes["rejected"]).toBeGreaterThan(2000);
    // served requests spent about their service time in the node (no queue at all)
    expect(relErr(probe?.latency.mean(0, Math.ceil(m.endTime) + 1) ?? 0, 1)).toBeLessThan(0.1);
  });

  test("the same seed gives the same event log, another seed another one", () => {
    const scenario = {
      lambda: 0.5,
      nodes: [{ id: "s", type: "service", params: { service_ms: 1000 } }],
      target: "s",
      customers: 3000,
      warmup: 0,
    };
    const a = measure({ ...scenario, seeds: [1, 2] });
    const b = measure({ ...scenario, seeds: [1, 2] });
    expect(a.hashes).toEqual(b.hashes);
    expect(new Set(a.hashes).size).toBe(2);
  });
});
