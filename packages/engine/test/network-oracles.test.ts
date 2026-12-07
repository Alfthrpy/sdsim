import { describe, expect, test } from "vitest";
import {
  Station,
  serviceSampler,
  call,
  hold,
  Kernel,
  Network,
  Pool,
  Registry,
  reply,
  spawn,
  stream,
  type ComponentDescriptor,
  type ComponentModule,
  type Outcome,
  type Process,
} from "../src/index.ts";

// Two components written the way a component author writes them, run through Registry and Network.
// `app` holds one of `threads` slots for its own work AND while it waits for its downstream node (gate G2).

const num = (
  id: string,
  min: number,
  max: number,
  def: number,
  kind: "number" | "integer" = "number",
) => ({ id, label_key: `param.${id}`, kind, unit: "none", min, max, default: def }) as const;

const metrics = [
  { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean"] },
] as const;
// Test doubles: they prove the engine, not a component, so they claim no evidence.
const honesty = { label: "illustrative", assumption: "A-T1" } as const;

const appDescriptor: ComponentDescriptor = {
  kind: "component",
  id: "app",
  label_key: "component.app",
  parameters: [num("threads", 1, 100_000, 1, "integer"), num("mu", 0.1, 1_000_000, 2)],
  metrics,
  honesty,
};
const dbDescriptor: ComponentDescriptor = {
  kind: "component",
  id: "db",
  label_key: "component.db",
  parameters: [num("servers", 1, 100_000, 1, "integer"), num("mu", 0.1, 1_000_000, 2)],
  metrics,
  honesty,
};

const app: ComponentModule = {
  descriptor: appDescriptor,
  create(env) {
    const threads = new Pool(env.kernel, env.params["threads"] as number);
    const work = env.rng("service");
    const mu = env.params["mu"] as number;
    return function* (request) {
      yield threads.acquire();
      yield hold(work.exponential(mu));
      const next = env.downstream[0];
      const outcome: Outcome = next === undefined ? "ok" : yield call(next, request);
      threads.release();
      yield reply(outcome);
    };
  },
};
const db: ComponentModule = {
  descriptor: dbDescriptor,
  create(env) {
    const servers = new Pool(env.kernel, env.params["servers"] as number);
    const work = env.rng("service");
    const mu = env.params["mu"] as number;
    return function* () {
      yield servers.acquire();
      yield hold(work.exponential(mu));
      servers.release();
      yield reply("ok");
    };
  },
};

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const CUSTOMERS = 60_000;
const WARMUP = 6_000;

interface Config {
  lambda: number;
  app: Record<string, number>;
  db: Record<string, number>;
  /** The client calls the db node directly (no app in front). */
  direct?: boolean;
}

interface Measured {
  /** Pooled mean time in system, and the mean per seed, after the warm-up. */
  mean: number;
  perSeed: number[];
  p99: number;
  hashes: string[];
}

/**
 * Time in system as the client sees it, over the fixed seeds 1-10. Each seed discards the first 6000 of
 * 60000 customers; at rho <= 0.8 the queue forgets its empty start long before that, and the pooled
 * standard error is about 0.3% (about 0.7% half-width), which sets the tolerances below.
 */
function measure(config: Config): Measured {
  const registry = new Registry();
  registry.register(app);
  registry.register(db);
  const all: number[] = [];
  const perSeed: number[] = [];
  const hashes: string[] = [];
  for (const seed of SEEDS) {
    const kernel = new Kernel();
    const network = new Network(kernel, registry, seed);
    const front = network.add("front", "app", config.app);
    const back = network.add("back", "db", config.db);
    network.connect("front", "back");
    const target = config.direct === true ? back : front;
    const arrivals = stream(seed, "client", "arrivals");
    let served = 0;
    let sum = 0;
    spawn(
      kernel,
      (function* (): Process {
        for (let id = 0; id < CUSTOMERS; id++) {
          yield hold(arrivals.exponential(config.lambda));
          const index = id;
          spawn(
            kernel,
            (function* (): Process {
              const born = kernel.now;
              yield call(target, { id: index, key: 0 });
              if (index >= WARMUP) {
                all.push(kernel.now - born);
                sum += kernel.now - born;
              }
              served++;
            })(),
          );
        }
      })(),
    );
    kernel.run();
    expect(served).toBe(CUSTOMERS); // nobody stuck
    perSeed.push(sum / (CUSTOMERS - WARMUP));
    hashes.push(kernel.logHash);
  }
  const sorted = Float64Array.from(all).sort();
  return {
    mean: all.reduce((x, y) => x + y, 0) / all.length,
    perSeed,
    p99: sorted[Math.floor(0.99 * (sorted.length - 1))] as number,
    hashes,
  };
}

const relErr = (got: number, want: number): number => Math.abs(got - want) / want;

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

/**
 * Pooled mean within 2% (about 6 standard errors; PLAN 9.1 allows 5%) and every seed within `perSeed`.
 * One seed is noisier than the pool, more so at high load: at rho 0.8 a single seed was seen 6% off, so
 * that test allows 10%, the bar PLAN 9.1 sets for Erlang C.
 */
function expectMean(m: Measured, want: number, perSeed = 0.05): void {
  expect(relErr(m.mean, want)).toBeLessThan(0.02);
  for (const seedMean of m.perSeed) expect(relErr(seedMean, want)).toBeLessThan(perSeed);
}

describe("components built through the registry match queueing theory", () => {
  test("tandem: app as a delay station (M/M/inf) then db as M/M/1 (Jackson)", () => {
    // lambda 0.5, app mu 2 (never queues: 100000 threads), db mu 1: W = 1/2 + 1/(1 - 0.5) = 2.5
    expectMean(
      measure({ lambda: 0.5, app: { threads: 100_000, mu: 2 }, db: { servers: 1, mu: 1 } }),
      2.5,
    );
  });

  test("one thread held while waiting downstream: M/G/1 with S = Exp(2) + Exp(2) (Pollaczek-Khinchine)", () => {
    // The thread is busy for its own work plus the db call, and the db never queues (100000 servers).
    // E[S] = 1, Var[S] = 1/4 + 1/4, E[S^2] = 1.5, lambda 0.5, rho 0.5:
    // Wq = lambda E[S^2] / (2 (1 - rho)) = 0.75, W = Wq + E[S] = 1.75.
    expectMean(
      measure({ lambda: 0.5, app: { threads: 1, mu: 2 }, db: { servers: 100_000, mu: 2 } }),
      1.75,
    );
  });

  test("four threads held across the call: M/M/4 (Erlang C), the service being the db's Exp(1) delay", () => {
    // The app's own work is Exp(1e6), a millionth of the service; the db never queues, so each thread is
    // busy for Exp(1): M/M/4 at lambda 3.2, rho 0.8. W = C(4, 3.2) / (4 - 3.2) + 1.
    const want = erlangC(4, 3.2) / (4 - 3.2) + 1;
    expectMean(
      measure({ lambda: 3.2, app: { threads: 4, mu: 1_000_000 }, db: { servers: 100_000, mu: 1 } }),
      want,
      0.1,
    );
  });

  test("Station: M/M/4 built from the Station primitive (Erlang C)", () => {
    const perSeed: number[] = [];
    let all = 0;
    let n = 0;
    for (const seed of SEEDS) {
      const kernel = new Kernel();
      const station = new Station(
        kernel,
        4,
        serviceSampler("exponential", 1, stream(seed, "station", "service")),
      );
      const arrivals = stream(seed, "client", "arrivals");
      let sum = 0;
      let counted = 0;
      spawn(
        kernel,
        (function* (): Process {
          for (let id = 0; id < CUSTOMERS; id++) {
            yield hold(arrivals.exponential(3.2));
            const index = id;
            spawn(
              kernel,
              (function* (): Process {
                const born = kernel.now;
                yield* station.serve();
                if (index >= WARMUP) {
                  sum += kernel.now - born;
                  counted++;
                }
              })(),
            );
          }
        })(),
      );
      kernel.run();
      expect([station.pool.busy, station.pool.waiting]).toEqual([0, 0]);
      perSeed.push(sum / counted);
      all += sum;
      n += counted;
    }
    expectMean(
      { mean: all / n, perSeed, p99: 0, hashes: [] },
      erlangC(4, 3.2) / (4 - 3.2) + 1,
      0.1,
    );
  });

  test("a FIFO pool: the M/M/1 sojourn is Exp(mu - lambda), so p99 = ln(100) / (mu - lambda) within 10%", () => {
    // Mean times are the same for every work-conserving discipline; only the tail tells FIFO from LIFO.
    // lambda 0.5, mu 1: p99 = ln(100) / 0.5 = 9.21 (a LIFO pool gives about 14.5).
    const m = measure({
      lambda: 0.5,
      app: { threads: 1, mu: 1 },
      db: { servers: 1, mu: 1 },
      direct: true,
    });
    expectMean(m, 2);
    expect(relErr(m.p99, Math.log(100) / 0.5)).toBeLessThan(0.1);
  });

  test("the same runs repeat bit for bit: identical hashes per seed, different across seeds", () => {
    const config: Config = { lambda: 0.5, app: { threads: 1, mu: 2 }, db: { servers: 1, mu: 3 } };
    const a = measure(config);
    const b = measure(config);
    expect(a.hashes).toEqual(b.hashes);
    expect(new Set(a.hashes).size).toBe(SEEDS.length);
    expect(a.mean).toBe(b.mean);
  });
});

// Not covered here, on purpose: threads that block on a finite db pool (a blocking tandem has no closed
// form). It needs the cross-check against Ciw (V3) before any component built on it is labelled modeled.
