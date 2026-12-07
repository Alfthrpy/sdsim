import { describe, expect, test } from "vitest";
import {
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
const honesty = { label: "modeled", evidence: ["V1.test.network"] } as const;

const appDescriptor: ComponentDescriptor = {
  kind: "component",
  id: "app",
  label_key: "component.app",
  parameters: [num("threads", 1, 100_000, 1, "integer"), num("mu", 0.1, 100, 2)],
  metrics,
  honesty,
};
const dbDescriptor: ComponentDescriptor = {
  kind: "component",
  id: "db",
  label_key: "component.db",
  parameters: [num("servers", 1, 100_000, 1, "integer"), num("mu", 0.1, 100, 2)],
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
}

/** Mean time in system seen by the client, pooled over the fixed seeds, after the warm-up. */
function meanSojourn(config: Config): { mean: number; hashes: string[] } {
  const registry = new Registry();
  registry.register(app);
  registry.register(db);
  let sum = 0;
  let count = 0;
  const hashes: string[] = [];
  for (const seed of SEEDS) {
    const kernel = new Kernel();
    const network = new Network(kernel, registry, seed);
    const front = network.add("front", "app", config.app);
    network.add("back", "db", config.db);
    network.connect("front", "back");
    const arrivals = stream(seed, "client", "arrivals");
    let served = 0;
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
              yield call(front, { id: index, key: 0 });
              if (index >= WARMUP) {
                sum += kernel.now - born;
                count++;
              }
              served++;
            })(),
          );
        }
      })(),
    );
    kernel.run();
    expect(served).toBe(CUSTOMERS); // nobody stuck
    hashes.push(kernel.logHash);
  }
  return { mean: sum / count, hashes };
}

describe("components built through the registry match queueing theory", () => {
  test("tandem: app as a delay station (M/M/inf) then db as M/M/1 (Jackson), mean within 5%", () => {
    // lambda 0.5, app mu 2 (never queues: 100000 threads), db mu 1: W = 1/2 + 1/(1 - 0.5) = 2.5
    const { mean } = meanSojourn({
      lambda: 0.5,
      app: { threads: 100_000, mu: 2 },
      db: { servers: 1, mu: 1 },
    });
    expect(Math.abs(mean - 2.5) / 2.5).toBeLessThan(0.05);
  });

  test("one thread held while waiting downstream: M/G/1 with S = Exp(2) + Exp(2) (Pollaczek-Khinchine), mean within 5%", () => {
    // The thread is busy for its own work plus the db call, and the db never queues (100000 servers).
    // E[S] = 1, Var[S] = 1/4 + 1/4, E[S^2] = 1.5, lambda 0.5, rho 0.5:
    // Wq = lambda E[S^2] / (2 (1 - rho)) = 0.75, W = Wq + E[S] = 1.75.
    const { mean } = meanSojourn({
      lambda: 0.5,
      app: { threads: 1, mu: 2 },
      db: { servers: 100_000, mu: 2 },
    });
    expect(Math.abs(mean - 1.75) / 1.75).toBeLessThan(0.05);
  });

  test("the same runs repeat bit for bit: identical hashes per seed, different across seeds", () => {
    const config: Config = { lambda: 0.5, app: { threads: 1, mu: 2 }, db: { servers: 1, mu: 3 } };
    const a = meanSojourn(config);
    const b = meanSojourn(config);
    expect(a.hashes).toEqual(b.hashes);
    expect(new Set(a.hashes).size).toBe(SEEDS.length);
    expect(a.mean).toBe(b.mean);
  });
});
