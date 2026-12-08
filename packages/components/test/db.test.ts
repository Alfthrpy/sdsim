import { describe, expect, test, vi } from "vitest";
import {
  call,
  Kernel,
  Network,
  Registry,
  spawn,
  stream,
  type ComponentModule,
  type Process,
} from "@sdsim/engine";
import { client, db } from "../src/index.ts";
import { erlangC, missNode, relErr } from "./harness.ts";
import { serverBehavior } from "../src/server.ts";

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

  test("more connections do not slow the same load down: pool 2, 4 and 16 over five seeds", () => {
    const mean = (pool: number): number =>
      nodeMean(
        [1, 2, 3, 4, 5].map((seed) =>
          run({ seed, until: 3000, rate: 1.5, readShare: 1, db: { pool, read_ms: 1000 } }),
        ),
      );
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
  test("every write commits exactly once even though most clients gave up long before", () => {
    // 5 rps for 300 s, then none until 3000 s so everything drains; 30% writes of 2 s mean, a 100 ms timeout
    const seed = 1;
    const registry = new Registry();
    registry.register(client);
    registry.register(db);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, seed, {
      traffic: {
        schedule: [
          { at_s: 0, rate: 5 },
          { at_s: 300, rate: 0 },
        ],
        read_share: 0.7,
      },
    });
    network.add("users", "client", { timeout_ms: 100 });
    network.add("db", "db", { pool: 64, read_ms: 50, write_ms: 2000 });
    network.connect("users", "db");
    kernel.run({ untilTime: 3000 });
    const l = network.recorder.logical;
    // the client draws one number from its own "mix" stream per request: rebuild the count of writes
    const mix = stream(seed, "users", "mix");
    let writes = 0;
    for (let i = 0; i < l.offered.total; i++) if (mix.uniform() >= 0.7) writes++;
    expect(writes).toBeGreaterThan(300);
    expect(network.recorder.counter("db", "commits").total).toBe(writes);
    expect(network.recorder.node("db").completed.total).toBe(l.offered.total);
    // about 95% of the writes (mean 2 s, timeout 0.1 s) end as a failure at the client, and reads mostly succeed
    expect(l.failed.total).toBeGreaterThan(0.9 * writes);
    expect(l.goodput.total).toBeGreaterThan(0.5 * (l.offered.total - writes));
  });

  test("reads commit nothing", () => {
    const { network } = run({ seed: 1, until: 100, rate: 20, readShare: 1, db: { pool: 8 } });
    expect(network.recorder.counter("db", "commits").total).toBe(0);
  });

  test("the commit happens while the connection is still held and before the caller hears back", () => {
    // one connection, two writes arriving together: at the first commit the second still waits
    const seen: Array<{ busy: number; waiting: number; callerResumed: number }> = [];
    let resumed = 0;
    let pool: { busy: number; waiting: number } | undefined;
    const spy: ComponentModule = {
      descriptor: { ...missNode.descriptor, id: "spy" },
      create: (env) =>
        serverBehavior(
          {
            ...env,
            pool: (name, capacity, order) => {
              const made = env.pool(name, capacity, order);
              pool = made;
              return made;
            },
          },
          {
            slots: 1,
            serviceMs: 100,
            writeServiceMs: 100,
            serviceCv: 1,
            queueLimit: 10,
            discipline: "fifo",
            onServed: () => {
              seen.push({
                busy: pool?.busy ?? -1,
                waiting: pool?.waiting ?? -1,
                callerResumed: resumed,
              });
            },
          },
        ),
    };
    const registry = new Registry();
    registry.register(spy);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1);
    const node = network.add("spy", "spy");
    for (const id of [1, 2]) {
      spawn(
        kernel,
        (function* (): Process {
          yield call(node, { id, key: 0, write: true });
          resumed++;
        })(),
      );
    }
    kernel.run();
    expect(seen).toEqual([
      { busy: 1, waiting: 1, callerResumed: 0 },
      { busy: 1, waiting: 0, callerResumed: 1 },
    ]);
  });
});
