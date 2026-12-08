import { describe, expect, test, vi } from "vitest";
import { Kernel, Network, Registry } from "@sdsim/engine";
import { client, db } from "../src/index.ts";
import { erlangC, relErr } from "./harness.ts";

vi.setConfig({ testTimeout: 60_000 });

// The `db` component behind a client (which supplies the read/write mix), against queueing theory.
// The title of each describe block is an evidence id of the descriptor.

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

interface Done {
  network: Network;
  kernel: Kernel;
}

function run(options: {
  seed: number;
  until: number;
  rate: number;
  readShare: number;
  db: Record<string, number>;
  timeoutMs?: number;
}): Done {
  const registry = new Registry();
  registry.register(client);
  registry.register(db);
  const kernel = new Kernel();
  const network = new Network(kernel, registry, options.seed, {
    traffic: { schedule: [{ at_s: 0, rate: options.rate }], read_share: options.readShare },
  });
  network.add("users", "client", { timeout_ms: options.timeoutMs ?? 30_000 });
  network.add("db", "db", options.db);
  network.connect("users", "db");
  kernel.run({ untilTime: options.until });
  network.recorder.close(options.until);
  return { network, kernel };
}

/** Mean time in the node over the seeds (the node's latency histogram, whole run). */
function nodeMean(runs: Done[]): number {
  let sum = 0;
  let count = 0;
  for (const r of runs) {
    const l = r.network.recorder.node("db").latency;
    sum += l.sum;
    count += l.count;
  }
  return sum / count;
}

describe("V1.db.pool", () => {
  test("reads only: a pool of 4 connections is M/M/4 (Erlang C), rho 0.8", () => {
    // mean read 1 s, lambda 3.2
    const runs = SEEDS.map((seed) =>
      run({ seed, until: 12_000, rate: 3.2, readShare: 1, db: { pool: 4, read_ms: 1000 } }),
    );
    const want = erlangC(4, 3.2) / (4 - 3.2) + 1;
    expect(relErr(nodeMean(runs), want)).toBeLessThan(0.03);
  });

  test("more connections never make it slower: the same load, pool 2, 4 and 16", () => {
    const mean = (pool: number): number =>
      nodeMean([
        run({ seed: 1, until: 3000, rate: 1.5, readShare: 1, db: { pool, read_ms: 1000 } }),
      ]);
    expect(mean(4)).toBeLessThan(mean(2));
    expect(mean(16)).toBeLessThanOrEqual(mean(4) * 1.001);
  });
});

describe("V1.db.mixed-service", () => {
  test("a read/write mix with different times is M/G/1 at one connection (Pollaczek-Khinchine)", () => {
    // reads 0.5 s (75%), writes 1.5 s (25%), each exponential: E[S] = 0.75, E[S^2] = 2 (0.75 0.25 + 0.25 2.25) = 1.5.
    // lambda 0.8: rho 0.6, Wq = lambda E[S^2] / (2 (1 - rho)) = 1.5, W = 2.25.
    const runs = SEEDS.map((seed) =>
      run({
        seed,
        until: 20_000,
        rate: 0.8,
        readShare: 0.75,
        db: { pool: 1, read_ms: 500, write_ms: 1500 },
      }),
    );
    expect(relErr(nodeMean(runs), 2.25)).toBeLessThan(0.04);
    for (const r of runs) {
      expect(
        relErr(r.network.recorder.node("db").metrics(500, 19_500).utilization, 0.6),
      ).toBeLessThan(0.05);
    }
  });

  test("writes are slower than reads when write_ms is larger (the mean follows the mix)", () => {
    const mean = (readShare: number): number =>
      nodeMean([
        run({
          seed: 2,
          until: 4000,
          rate: 0.2,
          readShare,
          db: { pool: 8, read_ms: 100, write_ms: 900 },
        }),
      ]);
    expect(relErr(mean(1), 0.1)).toBeLessThan(0.1);
    expect(relErr(mean(0), 0.9)).toBeLessThan(0.1);
    expect(mean(0.5)).toBeGreaterThan(mean(1));
  });
});

describe("V1.db.commit-point", () => {
  test("a write commits when its service ends, even if the client gave up long before", () => {
    // 30% writes of 2 s each, a 100 ms client timeout: every client gives up, yet every write commits
    const { network } = run({
      seed: 1,
      until: 600,
      rate: 5,
      readShare: 0.7,
      db: { pool: 64, read_ms: 50, write_ms: 2000 },
      timeoutMs: 100,
    });
    const l = network.recorder.logical;
    const commits = network.recorder.counter("db", "commits");
    expect(l.goodput.total).toBeLessThan(l.offered.total * 0.8); // most writes timed out
    const arrivals = network.recorder.node("db").arrivals.total;
    expect(arrivals).toBe(l.offered.total);
    // the run drained its tail: commits equal the writes that reached the db, minus those still in service at 600 s
    expect(commits.total).toBeGreaterThan(0.25 * arrivals - 250);
    expect(commits.total).toBeLessThan(0.35 * arrivals + 50);
  });

  test("reads commit nothing", () => {
    const { network } = run({ seed: 1, until: 100, rate: 20, readShare: 1, db: { pool: 8 } });
    expect(network.recorder.counter("db", "commits").total).toBe(0);
  });

  test("a commit is counted once per write and at the time its service ended", () => {
    const { network } = run({
      seed: 3,
      until: 200,
      rate: 2,
      readShare: 0,
      db: { pool: 100, write_ms: 1000 },
    });
    const commits = network.recorder.counter("db", "commits");
    const done = network.recorder.node("db").completed;
    // every completed attempt at the db is a committed write, in the same bucket
    for (let t = 0; t < 200; t += 20) expect(commits.sum(t, t + 20)).toBe(done.sum(t, t + 20));
  });
});
