import { describe, expect, test, vi } from "vitest";
import {
  call,
  hold,
  Kernel,
  Network,
  Registry,
  reply,
  spawn,
  stream,
  type ComponentModule,
  type Outcome,
  type Process,
  type Request,
} from "@sdsim/engine";
import { apiServer, cache, cacheHitRatio, client, db } from "../src/index.ts";
import { answers } from "./harness.ts";

vi.setConfig({ testTimeout: 60_000 });

// The `cache` component against closed-form results for LRU and TTL caches, and against its own contract
// (what a hit, a miss, a fill and a write do). The title of each describe block with a V-prefix is an
// evidence id of the descriptor.

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Params = Record<string, number | string | boolean>;

interface Setup {
  seed: number;
  until: number;
  rate: number;
  keys: number;
  skew: number;
  cache: Params;
  /** Look-aside (the api-server asks the cache, then the db) unless "read-through" (cache -> db). */
  mode?: "look-aside" | "read-through";
  db?: Params;
  readShare?: number;
}

interface Done {
  network: Network;
  kernel: Kernel;
}

/** Users -> app -> cache and db, driven by the client at `rate`, key popularity Zipf(keys, skew). */
function run(s: Setup): Done {
  const registry = new Registry();
  for (const m of [client, apiServer, cache, db]) registry.register(m);
  const kernel = new Kernel();
  const network = new Network(kernel, registry, s.seed, {
    traffic: {
      schedule: [{ at_s: 0, rate: s.rate }],
      read_share: s.readShare ?? 1,
      keys: s.keys,
      skew: s.skew,
    },
  });
  const mode = s.mode ?? "look-aside";
  network.add("users", "client", { timeout_ms: 30_000 });
  network.add("app", "api-server", { threads: 1024, service_ms: 0.01 });
  network.add("cache", "cache", { ...s.cache, mode });
  network.add("db", "db", { pool: 1024, read_ms: 0.01, ...s.db });
  network.connect("users", "app");
  network.connect("app", "cache");
  if (mode === "look-aside") network.connect("app", "db");
  else network.connect("cache", "db");
  kernel.run({ untilTime: s.until });
  network.recorder.close(s.until);
  return { network, kernel };
}

/** Che's approximation of the LRU hit ratio under independent requests with probabilities `p`, for `size` slots. */
function che(p: readonly number[], size: number): number {
  const filled = (t: number): number => p.reduce((sum, x) => sum + (1 - Math.exp(-x * t)), 0);
  let lo = 0;
  let hi = 1;
  while (filled(hi) < size) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (filled(mid) < size) lo = mid;
    else hi = mid;
  }
  const t = (lo + hi) / 2;
  return p.reduce((sum, x) => sum + x * (1 - Math.exp(-x * t)), 0);
}

/** The probability of key i under the workload's Zipf law: proportional to (i + 1)^-skew. */
const popularity = (keys: number, skew: number): number[] => {
  const weights = Array.from({ length: keys }, (_, i) => Math.pow(i + 1, -skew));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
};

describe("V1.cache.lru-uniform", () => {
  // Uniform keys: whatever the order of earlier requests, a full LRU cache holds a uniformly random subset of
  // `size` keys, so a request hits with probability size / keys exactly.
  test.each([0.05, 0.2, 0.5])("capacity %s of the keys gives a hit ratio equal to it", (share) => {
    for (const seed of SEEDS) {
      const { network } = run({
        seed,
        until: 150,
        rate: 200,
        keys: 1000,
        skew: 0,
        cache: { capacity_pct: share * 100, ttl_s: 86_400, hit_ms: 0 },
      });
      const got = cacheHitRatio(network.recorder, "cache", 30, 150);
      expect(Math.abs(got - share), `seed ${seed}`).toBeLessThan(0.01);
    }
  });
});

describe("V1.cache.che-zipf", () => {
  // Skewed keys: Che's approximation of LRU under independent requests. It is an approximation, so the bar is 0.015
  // absolute, not the 0.01 of the exact case (measured: at most 0.005 off over eight seeds, five settings).
  test.each([
    [1.0, 10],
    [1.0, 30],
    [0.7, 20],
  ])("skew %s, capacity %s%%", (skew, pct) => {
    const want = che(popularity(1000, skew), 1000 * (pct / 100));
    for (const seed of SEEDS) {
      const { network } = run({
        seed,
        until: 150,
        rate: 200,
        keys: 1000,
        skew,
        cache: { capacity_pct: pct, ttl_s: 86_400, hit_ms: 0 },
      });
      const got = cacheHitRatio(network.recorder, "cache", 30, 150);
      expect(Math.abs(got - want), `seed ${seed}: got ${got}, want ${want}`).toBeLessThan(0.015);
    }
  });

  test("a more skewed workload hits more, a bigger cache hits more", () => {
    const at = (skew: number, pct: number): number =>
      cacheHitRatio(
        run({
          seed: 1,
          until: 120,
          rate: 200,
          keys: 1000,
          skew,
          cache: { capacity_pct: pct, ttl_s: 86_400, hit_ms: 0 },
        }).network.recorder,
        "cache",
        20,
        120,
      );
    expect(at(1, 10)).toBeGreaterThan(at(0.5, 10));
    expect(at(1, 20)).toBeGreaterThan(at(1, 10));
  });
});

describe("V1.cache.ttl-cycle", () => {
  // One key at a time, no eviction (capacity 100%). A key's life: it is valid for T after it was stored; the next
  // request after that misses, and so do the requests that arrive before the fetch of the value lands, D after
  // the miss. With per-key rate l (Poisson): hits per cycle l T, misses 1 + l D, so hit ratio = l T / (1 + l D + l T).
  // That holds while l D is small. A request that missed during the fetch stores its own value too, and a
  // store restarts the time to live (as SET ... EX does), so with a long fetch the cache holds on a little
  // longer and the hit ratio is above the formula: the second test checks that against a plain reference.
  test.each([
    [1, 2, 50, 2 / (1 + 0.05 + 2)],
    [1, 5, 20, 5 / (1 + 0.02 + 5)],
    [0.5, 4, 100, 2 / (1 + 0.05 + 2)],
  ])("per-key rate %s, ttl %s s, source %s ms", (perKey, ttl, readMs, want) => {
    for (const seed of SEEDS) {
      const { network } = run({
        seed,
        until: 600,
        rate: perKey * 100,
        keys: 100,
        skew: 0,
        cache: { capacity_pct: 100, ttl_s: ttl, hit_ms: 0 },
        db: { read_ms: readMs },
      });
      const got = cacheHitRatio(network.recorder, "cache", 30, 600);
      expect(Math.abs(got - want), `seed ${seed}: got ${got}, want ${want}`).toBeLessThan(0.01);
    }
  });

  /** One key by itself, written out plainly: every miss stores its value D later and the store restarts the ttl. */
  function reference(rate: number, ttl: number, fetchMean: number, horizon: number, seed: number) {
    const arrivals = stream(seed, "reference", "arrivals");
    const fetches = stream(seed, "reference", "fetches");
    const pending: number[] = [];
    let validUntil = Number.NEGATIVE_INFINITY;
    let hits = 0;
    let total = 0;
    for (let t = arrivals.exponential(rate); t < horizon; t += arrivals.exponential(rate)) {
      pending.sort((a, b) => a - b);
      while (pending.length > 0 && (pending[0] as number) <= t) {
        validUntil = (pending.shift() as number) + ttl;
      }
      total++;
      if (t < validUntil) hits++;
      else pending.push(t + fetches.exponential(1 / fetchMean));
    }
    return hits / total;
  }

  test("with a long fetch it follows a plain one-key reference, above the formula", () => {
    // l = 1 per key, T = 2 s, D = 0.5 s: the formula gives 0.571
    const formula = 2 / (1 + 0.5 + 2);
    const ref = reference(1, 2, 0.5, 200_000, 1);
    expect(ref).toBeGreaterThan(formula + 0.02);
    for (const seed of SEEDS) {
      const { network } = run({
        seed,
        until: 600,
        rate: 100,
        keys: 100,
        skew: 0,
        cache: { capacity_pct: 100, ttl_s: 2, hit_ms: 0 },
        db: { read_ms: 500 },
      });
      const got = cacheHitRatio(network.recorder, "cache", 30, 600);
      expect(Math.abs(got - ref), `seed ${seed}: got ${got}, reference ${ref}`).toBeLessThan(0.01);
    }
  });

  test("a time to live of 0 and a capacity of 0 both mean nothing is ever kept", () => {
    for (const cacheParams of [
      { capacity_pct: 50, ttl_s: 0 },
      { capacity_pct: 0, ttl_s: 60 },
    ]) {
      const { network } = run({
        seed: 1,
        until: 30,
        rate: 100,
        keys: 100,
        skew: 1,
        cache: { ...cacheParams, hit_ms: 0 },
      });
      expect(network.recorder.counter("cache", "hits").total).toBe(0);
      expect(network.recorder.counter("cache", "fills").total).toBe(0);
      expect(network.recorder.counter("cache", "misses").total).toBeGreaterThan(2000);
    }
  });
});

describe("V1.cache.cold-start", () => {
  // An empty cache that can hold everything and never expires (T infinite) with a fetch that lands at once: a
  // request at time t hits exactly when its key was asked for before, so the expected hit ratio at t is
  // sum p_i (1 - exp(-lambda p_i t)). The first seconds of a run therefore follow this rising curve, from
  // zero up to the share of requests whose key has been seen.
  test("the hit ratio of a cold cache rises along sum p (1 - exp(-lambda p t))", () => {
    const keys = 1000;
    const rate = 200;
    const p = popularity(keys, 1);
    const expected = (from: number, to: number): number => {
      const steps = 50;
      let sum = 0;
      for (let k = 0; k < steps; k++) {
        const t = from + ((k + 0.5) / steps) * (to - from);
        sum += p.reduce((s, x) => s + x * (1 - Math.exp(-rate * x * t)), 0);
      }
      return sum / steps;
    };
    const windows: Array<[number, number]> = [
      [0, 1],
      [1, 3],
      [3, 8],
      [8, 20],
      [20, 40],
    ];
    const runs = Array.from({ length: 30 }, (_, i) => i + 1).map((seed) =>
      run({
        seed,
        until: 40,
        rate,
        keys,
        skew: 1,
        cache: { capacity_pct: 100, ttl_s: 86_400, hit_ms: 0 },
      }),
    );
    let before = -1;
    for (const [from, to] of windows) {
      const hits = runs.reduce(
        (s, r) => s + r.network.recorder.counter("cache", "hits").sum(from, to),
        0,
      );
      const lookups = runs.reduce(
        (s, r) =>
          s +
          r.network.recorder.counter("cache", "hits").sum(from, to) +
          r.network.recorder.counter("cache", "misses").sum(from, to),
        0,
      );
      const got = hits / lookups;
      expect(Math.abs(got - expected(from, to)), `window ${from}-${to}: got ${got}`).toBeLessThan(
        0.02,
      );
      expect(got).toBeGreaterThan(before);
      before = got;
    }
  });
});

describe("V1.cache.coalescing", () => {
  // Read-through, one key, request rate l, time to live T, a source that takes D per fetch (never queues). With
  // coalescing a cycle is: valid for T, wait 1/l for the next request, fetch for D, and exactly one fetch is
  // made per cycle: fetches per second = 1 / (T + 1/l + D). Without it every request that arrives during the
  // fetch also fetches: (1 + l D) per cycle.
  const setup = (coalesce: boolean, seed: number): Done =>
    run({
      seed,
      until: 600,
      rate: 100,
      keys: 1,
      skew: 0,
      mode: "read-through",
      cache: { capacity_pct: 100, ttl_s: 2, hit_ms: 0, coalesce },
      db: { read_ms: 500 },
    });
  const fetches = (d: Done): number => d.network.recorder.node("db").arrivals.total;

  test("with coalescing the source sees one fetch per cycle", () => {
    const cycle = 2 + 1 / 100 + 0.5;
    for (const seed of SEEDS) {
      const d = setup(true, seed);
      expect(Math.abs(fetches(d) / 600 - 1 / cycle) / (1 / cycle), `seed ${seed}`).toBeLessThan(
        0.05,
      );
      expect(d.network.recorder.counter("cache", "coalesced").total).toBeGreaterThan(1000);
    }
  });

  test("without coalescing every miss fetches, so the source sees far more", () => {
    // Every request that arrives before the first fetch lands fetches too, so a cycle costs many fetches
    // instead of one (how many depends on the spread of the fetch time, so only the order of magnitude is checked).
    for (const seed of SEEDS) {
      const alone = setup(true, seed);
      const together = setup(false, seed);
      expect(fetches(together)).toBe(together.network.recorder.counter("cache", "misses").total);
      expect(fetches(alone)).toBe(alone.network.recorder.counter("cache", "misses").total);
      expect(fetches(together)).toBeGreaterThan(fetches(alone) * 2);
      expect(together.network.recorder.counter("cache", "coalesced").total).toBe(0);
    }
  });

  test("a failing fetch fails everyone waiting on it, stores nothing and leaves no one parked", () => {
    const registry = new Registry();
    registry.register(cache);
    registry.register(slowError);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1);
    network.add("cache", "cache", { mode: "read-through", coalesce: true, hit_ms: 0, ttl_s: 60 });
    network.add("source", "slow-error");
    network.connect("cache", "source");
    const seen = askAt(kernel, network, [
      { at: 0, key: 7 },
      { at: 0.1, key: 7 },
      { at: 0.2, key: 7 },
      { at: 0.2, key: 8 },
    ]);
    kernel.run();
    expect(seen.map((x) => x.outcome)).toEqual(["error", "error", "error", "error"]);
    expect(network.recorder.counter("cache", "fills").total).toBe(0);
    expect(network.recorder.counter("cache", "coalesced").total).toBe(2);
    expect(network.recorder.counter("cache", "misses").total).toBe(2);
    expect(network.leaks()).toEqual([]);
    // the followers wait for the leader: all three answers of key 7 come together, 1 s after the first request
    expect(seen.slice(0, 3).map((x) => x.at)).toEqual([1, 1, 1]);
  });

  test("fetches of different keys are not merged, and a waiter gets the fetch of its own key", () => {
    const registry = new Registry();
    registry.register(cache);
    registry.register(slow);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1);
    network.add("cache", "cache", { mode: "read-through", coalesce: true, hit_ms: 0, ttl_s: 60 });
    network.add("source", "slow-ok");
    network.connect("cache", "source");
    const seen = askAt(kernel, network, [
      { at: 0, key: 1 },
      { at: 0.5, key: 2 },
      { at: 0.6, key: 1 },
      { at: 3, key: 1 },
    ]);
    kernel.run();
    expect(seen.map((x) => [x.outcome, x.at])).toEqual([
      ["ok", 1],
      ["ok", 1.5],
      ["ok", 1],
      ["ok", 3],
    ]);
    expect(network.recorder.counter("cache", "hits").total).toBe(1);
    expect(network.recorder.counter("cache", "coalesced").total).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Behavior of one cache, driven directly.

/** A source that answers after one second: `slow-ok` with ok, `slow-error` with error. */
const slow: ComponentModule = {
  descriptor: { ...answers("slow", "ok").descriptor, id: "slow-ok" },
  create: () =>
    function* () {
      yield hold(1);
      yield reply("ok");
    },
};
const slowError: ComponentModule = {
  descriptor: { ...answers("slow", "ok").descriptor, id: "slow-error" },
  create: () =>
    function* () {
      yield hold(1);
      yield reply("error");
    },
};

interface Ask {
  at: number;
  key: number;
  write?: boolean;
  fill?: boolean;
}

/** Send each ask to the node "cache" at its time; the result lists outcome and answer time in the order of `asks`. */
function askAt(
  kernel: Kernel,
  network: Network,
  asks: readonly Ask[],
): Array<{ outcome: Outcome | undefined; at: number }> {
  const target = network.node("cache");
  if (target === undefined) throw new Error("no cache node");
  const seen = asks.map(() => ({ outcome: undefined as Outcome | undefined, at: Number.NaN }));
  asks.forEach((ask, index) => {
    spawn(
      kernel,
      (function* (): Process {
        yield hold(ask.at);
        const request: Request = {
          id: index,
          key: ask.key,
          ...(ask.write === true ? { write: true } : {}),
          ...(ask.fill === true ? { fill: true } : {}),
        };
        const outcome: Outcome = yield call(target, request);
        const entry = seen[index];
        if (entry !== undefined) {
          entry.outcome = outcome;
          entry.at = kernel.now;
        }
      })(),
    );
  });
  return seen;
}

/** A cache with `keys` keys in the workload and no source (look-aside), plus a counting source for read-through. */
function single(params: Params, keys = 10, source?: ComponentModule) {
  const registry = new Registry();
  registry.register(cache);
  if (source !== undefined) registry.register(source);
  const kernel = new Kernel();
  const network = new Network(kernel, registry, 1, {
    traffic: { schedule: [{ at_s: 0, rate: 0 }], keys },
  });
  network.add("cache", "cache", { hit_ms: 0, ...params });
  if (source !== undefined) {
    network.add("source", source.descriptor.id);
    network.connect("cache", "source");
  }
  const counter = (name: string): number => network.recorder.counter("cache", name).total;
  return { kernel, network, counter };
}

describe("a look-aside cache", () => {
  test("answers miss until a fill arrives, then hit; a hit does not extend the time to live", () => {
    const { kernel, network, counter } = single({ capacity_pct: 100, ttl_s: 10 });
    const seen = askAt(kernel, network, [
      { at: 0, key: 3 }, // miss
      { at: 1, key: 3, fill: true },
      { at: 2, key: 3 }, // hit
      { at: 9.999, key: 3 }, // hit
      { at: 10.999, key: 3 }, // stored at 1, so valid until 11: still a hit
      { at: 11, key: 3 }, // miss: valid only while now < stored + ttl
      { at: 12, key: 3, fill: true },
      { at: 13, key: 3 }, // hit again after a refill
    ]);
    kernel.run();
    expect(seen.map((x) => x.outcome)).toEqual([
      "miss",
      "ok",
      "ok",
      "ok",
      "ok",
      "miss",
      "ok",
      "ok",
    ]);
    expect([counter("hits"), counter("misses"), counter("fills")]).toEqual([4, 2, 2]);
  });

  test("a lookup costs hit_ms for a hit and for a miss", () => {
    const { kernel, network } = single({ capacity_pct: 100, ttl_s: 10, hit_ms: 5 });
    const seen = askAt(kernel, network, [
      { at: 0, key: 1 },
      { at: 1, key: 1, fill: true },
      { at: 2, key: 1 },
    ]);
    kernel.run();
    expect(seen.map((x) => x.at)).toEqual([0.005, 1, 2.005]);
  });

  test("evicts the least recently used key, and a hit counts as a use", () => {
    // 10 keys, 20%: two slots
    const { kernel, network, counter } = single({ capacity_pct: 20, ttl_s: 1000 });
    const seen = askAt(kernel, network, [
      { at: 1, key: 1, fill: true },
      { at: 2, key: 2, fill: true },
      { at: 3, key: 1 }, // hit: 1 is now more recent than 2
      { at: 4, key: 3, fill: true }, // full: 2 goes
      { at: 5, key: 2 }, // miss
      { at: 6, key: 1 }, // hit
      { at: 7, key: 3 }, // hit
    ]);
    kernel.run();
    expect(seen.map((x) => x.outcome)).toEqual(["ok", "ok", "ok", "ok", "miss", "ok", "ok"]);
    expect(counter("evictions")).toBe(1);
  });

  test("filling a key it holds refreshes it without evicting anything", () => {
    const { kernel, network, counter } = single({ capacity_pct: 20, ttl_s: 10 });
    const seen = askAt(kernel, network, [
      { at: 0, key: 1, fill: true },
      { at: 1, key: 2, fill: true },
      { at: 8, key: 1, fill: true }, // 1 now lives until 18
      { at: 12, key: 1 }, // hit (without the refresh it expired at 10)
    ]);
    kernel.run();
    expect(seen[3]?.outcome).toBe("ok");
    expect(counter("evictions")).toBe(0);
  });

  test("the capacity is the share of the workload's keys, rounded down", () => {
    for (const [pct, keys, slots] of [
      [0.15, 1000, 1],
      [50, 3, 1],
      [99.9, 10, 9],
      [29, 100, 29], // 29 / 100 * 100 is 28.999999999999996 in floating point
      [57, 100, 57],
    ] as const) {
      const { kernel, network, counter } = single({ capacity_pct: pct, ttl_s: 1000 }, keys);
      askAt(
        kernel,
        network,
        Array.from({ length: slots + 5 }, (_, k) => ({ at: k + 1, key: k % keys, fill: true })),
      );
      kernel.run();
      expect(counter("fills") - counter("evictions"), `${pct}% of ${keys}`).toBe(slots);
    }
  });

  test("writes are not looked up, not stored and do not invalidate", () => {
    const { kernel, network, counter } = single({ capacity_pct: 100, ttl_s: 100 });
    const seen = askAt(kernel, network, [
      { at: 0, key: 4, fill: true },
      { at: 1, key: 4, write: true }, // goes around: miss, not counted
      { at: 2, key: 5, write: true },
      { at: 3, key: 4 }, // still a hit: nothing was invalidated
      { at: 4, key: 5 }, // never stored
    ]);
    kernel.run();
    expect(seen.map((x) => x.outcome)).toEqual(["ok", "miss", "miss", "ok", "miss"]);
    expect([counter("hits"), counter("misses")]).toEqual([1, 1]);
  });

  test("fills are not requests: they do not show up in the node's arrivals", () => {
    const { kernel, network } = single({ capacity_pct: 100, ttl_s: 100 });
    askAt(kernel, network, [
      { at: 0, key: 1, fill: true },
      { at: 1, key: 1 },
    ]);
    kernel.run();
    expect(network.recorder.node("cache").arrivals.total).toBe(1);
    expect(network.recorder.node("cache").errors.total).toBe(0);
  });
});

describe("a read-through cache", () => {
  const counting = (outcome: Outcome): { module: ComponentModule; calls: () => number } => {
    let n = 0;
    return {
      calls: () => n,
      module: {
        descriptor: { ...answers("source", outcome).descriptor, id: "source" },
        create: () =>
          function* () {
            n++;
            yield hold(0.5);
            yield reply(outcome);
          },
      },
    };
  };

  test("fetches on a miss, stores what it got and answers from itself afterwards", () => {
    const source = counting("ok");
    const { kernel, network, counter } = single(
      { mode: "read-through", capacity_pct: 100, ttl_s: 100 },
      10,
      source.module,
    );
    const seen = askAt(kernel, network, [
      { at: 0, key: 2 },
      { at: 1, key: 2 },
      { at: 2, key: 3 },
      { at: 3, key: 2 },
    ]);
    kernel.run();
    expect(seen.map((x) => [x.outcome, x.at])).toEqual([
      ["ok", 0.5],
      ["ok", 1],
      ["ok", 2.5],
      ["ok", 3],
    ]);
    expect(source.calls()).toBe(2);
    expect([counter("hits"), counter("misses"), counter("fills")]).toEqual([2, 2, 2]);
  });

  test("does not store a failed fetch, and a source that only says miss is an error", () => {
    for (const outcome of ["error", "rejected", "miss"] as const) {
      const source = counting(outcome);
      const { kernel, network, counter } = single(
        { mode: "read-through", capacity_pct: 100, ttl_s: 100 },
        10,
        source.module,
      );
      const seen = askAt(kernel, network, [
        { at: 0, key: 2 },
        { at: 1, key: 2 },
      ]);
      kernel.run();
      expect(
        seen.map((x) => x.outcome),
        outcome,
      ).toEqual(["error", "error"]);
      expect(source.calls(), outcome).toBe(2);
      expect(counter("fills"), outcome).toBe(0);
    }
  });

  test("with no source behind it every miss is an error", () => {
    const { kernel, network } = single({ mode: "read-through", capacity_pct: 100, ttl_s: 100 });
    const seen = askAt(kernel, network, [{ at: 0, key: 2 }]);
    kernel.run();
    expect(seen[0]?.outcome).toBe("error");
  });

  test("a write is forwarded to the source and stored nowhere", () => {
    const source = counting("ok");
    const { kernel, network, counter } = single(
      { mode: "read-through", capacity_pct: 100, ttl_s: 100 },
      10,
      source.module,
    );
    const seen = askAt(kernel, network, [
      { at: 0, key: 2, write: true },
      { at: 1, key: 2 },
    ]);
    kernel.run();
    expect(seen.map((x) => [x.outcome, x.at])).toEqual([
      ["ok", 0.5],
      ["ok", 1.5],
    ]);
    expect(source.calls()).toBe(2);
    expect([counter("hits"), counter("misses"), counter("fills")]).toEqual([0, 1, 1]);
  });

  test("coalescing off by default: concurrent misses on one key each go to the source", () => {
    const source = counting("ok");
    const { kernel, network, counter } = single(
      { mode: "read-through", capacity_pct: 100, ttl_s: 100 },
      10,
      source.module,
    );
    askAt(kernel, network, [
      { at: 0, key: 2 },
      { at: 0.1, key: 2 },
      { at: 0.2, key: 2 },
    ]);
    kernel.run();
    expect(source.calls()).toBe(3);
    expect(counter("coalesced")).toBe(0);
  });

  test("coalescing on: they wait for one fetch and are counted apart from hits and misses", () => {
    const source = counting("ok");
    const { kernel, network, counter } = single(
      { mode: "read-through", capacity_pct: 100, ttl_s: 100, coalesce: true },
      10,
      source.module,
    );
    const seen = askAt(kernel, network, [
      { at: 0, key: 2 },
      { at: 0.1, key: 2 },
      { at: 0.2, key: 2 },
      { at: 2, key: 2 },
    ]);
    kernel.run();
    expect(source.calls()).toBe(1);
    expect(seen.map((x) => [x.outcome, x.at])).toEqual([
      ["ok", 0.5],
      ["ok", 0.5],
      ["ok", 0.5],
      ["ok", 2],
    ]);
    expect([counter("hits"), counter("misses"), counter("coalesced")]).toEqual([1, 1, 2]);
    expect(network.leaks()).toEqual([]);
  });

  test("coalesce has no effect in look-aside mode (the cache never sees the fetch)", () => {
    const { kernel, network, counter } = single({ capacity_pct: 100, ttl_s: 100, coalesce: true });
    const seen = askAt(kernel, network, [
      { at: 0, key: 2 },
      { at: 0.1, key: 2 },
    ]);
    kernel.run();
    expect(seen.map((x) => x.outcome)).toEqual(["miss", "miss"]);
    expect([counter("misses"), counter("coalesced")]).toEqual([2, 0]);
  });
});

describe("a look-aside cache behind an api-server", () => {
  /** users -> app -> [cache, db]: the db is called on misses only, and what it answered is stored. */
  function trio(readShare: number) {
    const registry = new Registry();
    for (const m of [client, apiServer, cache, db]) registry.register(m);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 5, {
      traffic: {
        schedule: [{ at_s: 0, rate: 100 }],
        read_share: readShare,
        keys: 20,
        skew: 0,
      },
    });
    network.add("users", "client", { timeout_ms: 30_000 });
    network.add("app", "api-server", { threads: 1024, service_ms: 0.01 });
    network.add("cache", "cache", { capacity_pct: 100, ttl_s: 86_400, hit_ms: 0 });
    network.add("db", "db", { pool: 1024, read_ms: 0.01, write_ms: 0.01 });
    network.connect("users", "app");
    network.connect("app", "cache");
    network.connect("app", "db");
    kernel.run({ untilTime: 60 });
    network.recorder.close(60);
    return network;
  }

  test("every key is read from the db once, then served by the cache", () => {
    const network = trio(1);
    const reads = network.recorder.node("db").arrivals.total;
    // 20 keys, 6000 requests over 60 s: the first request for a key misses; those that follow within the few
    // microseconds of the fetch are the only other misses, so the db sees little more than 20 reads
    expect(reads).toBeGreaterThanOrEqual(20);
    expect(reads).toBeLessThan(24);
    expect(network.recorder.counter("cache", "fills").total).toBe(20);
    expect(network.recorder.logical.metrics(0, 60).errorRate).toBe(0);
  });

  test("writes reach the db and are never stored: a key only ever written is never a hit", () => {
    const network = trio(0);
    const counters = ["hits", "misses", "fills"].map(
      (n) => network.recorder.counter("cache", n).total,
    );
    expect(counters).toEqual([0, 0, 0]);
    expect(network.recorder.node("db").arrivals.total).toBeGreaterThan(5000);
  });
});

describe("leaks", () => {
  test("a fetch that never answers leaves its leader and its follower visible to Network.leaks()", () => {
    const silent: ComponentModule = {
      descriptor: { ...answers("silent", "ok").descriptor, id: "silent" },
      create: () =>
        function* () {
          yield hold(Number.MAX_SAFE_INTEGER / 4);
          yield reply("ok");
        },
    };
    const { kernel, network } = single(
      { mode: "read-through", capacity_pct: 100, ttl_s: 60, coalesce: true },
      10,
      silent,
    );
    askAt(kernel, network, [
      { at: 0, key: 1 },
      { at: 1, key: 1 },
    ]);
    kernel.run({ untilTime: 100 });
    expect(network.leaks()).toEqual(["cache/flight-0: parked 1"]);
  });

  test("a gate is reused at once: a new fetch of another key takes the gate its predecessor just opened", () => {
    const registry = new Registry();
    registry.register(cache);
    registry.register(slow);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1, {
      traffic: { schedule: [{ at_s: 0, rate: 0 }], keys: 10 },
    });
    network.add("cache", "cache", { mode: "read-through", coalesce: true, hit_ms: 0, ttl_s: 60 });
    network.add("source", "slow-ok");
    network.connect("cache", "source");
    // key 1 is fetched from 0 to 1 with a waiter; key 2 starts exactly when key 1's fetch ends
    const seen = askAt(kernel, network, [
      { at: 0, key: 1 },
      { at: 0.5, key: 1 },
      { at: 1, key: 2 },
      { at: 1.5, key: 2 },
    ]);
    kernel.run();
    expect(seen.map((x) => [x.outcome, x.at])).toEqual([
      ["ok", 1],
      ["ok", 1],
      ["ok", 2],
      ["ok", 2],
    ]);
    expect(network.leaks()).toEqual([]);
  });
});

describe("determinism", () => {
  test("the same seed gives the same event log, with and without coalescing", () => {
    for (const coalesce of [false, true]) {
      const hashes = [1, 2].map(
        () =>
          run({
            seed: 11,
            until: 20,
            rate: 100,
            keys: 50,
            skew: 1,
            mode: "read-through",
            cache: { capacity_pct: 20, ttl_s: 3, coalesce },
            db: { read_ms: 200 },
          }).kernel.logHash,
      );
      expect(hashes[0]).toBe(hashes[1]);
    }
    const a = run({
      seed: 1,
      until: 20,
      rate: 100,
      keys: 50,
      skew: 1,
      cache: { capacity_pct: 20 },
    });
    const b = run({
      seed: 2,
      until: 20,
      rate: 100,
      keys: 50,
      skew: 1,
      cache: { capacity_pct: 20 },
    });
    expect(a.kernel.logHash).not.toBe(b.kernel.logHash);
  });

  test("golden event-log hashes", () => {
    const hash = (mode: "look-aside" | "read-through", coalesce: boolean): string =>
      run({
        seed: 11,
        until: 20,
        rate: 100,
        keys: 50,
        skew: 1,
        mode,
        cache: { capacity_pct: 20, ttl_s: 3, coalesce },
        db: { read_ms: 200 },
      }).kernel.logHash;
    expect([
      hash("look-aside", false),
      hash("read-through", false),
      hash("read-through", true),
    ]).toEqual(["8c2f78af", "4cf9fa8c", "98dc727c"]);
  });

  test("a run that drains leaves nothing held or parked", () => {
    const registry = new Registry();
    for (const m of [client, apiServer, cache, db]) registry.register(m);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 3, {
      traffic: {
        schedule: [
          { at_s: 0, rate: 50 },
          { at_s: 10, rate: 0 },
        ],
        keys: 30,
        skew: 1,
      },
    });
    network.add("users", "client", { timeout_ms: 30_000 });
    network.add("cache", "cache", { mode: "read-through", coalesce: true, ttl_s: 2 });
    network.add("db", "db", { pool: 2, read_ms: 100 });
    network.connect("users", "cache");
    network.connect("cache", "db");
    kernel.run();
    expect(network.leaks()).toEqual([]);
  });
});

describe("cacheHitRatio", () => {
  test("is hits over reads in the window, and NaN with no reads", () => {
    const { kernel, network } = single({ capacity_pct: 100, ttl_s: 100 });
    askAt(kernel, network, [
      { at: 0.5, key: 1 }, // miss
      { at: 1.5, key: 1, fill: true },
      { at: 2.5, key: 1 }, // hit
      { at: 3.5, key: 1 }, // hit
      { at: 4.5, key: 9, write: true }, // not a read
    ]);
    kernel.run();
    network.recorder.close(6);
    expect(cacheHitRatio(network.recorder, "cache", 0, 6)).toBeCloseTo(2 / 3, 12);
    expect(cacheHitRatio(network.recorder, "cache", 2, 4)).toBe(1);
    expect(cacheHitRatio(network.recorder, "cache", 0, 1)).toBe(0);
    expect(cacheHitRatio(network.recorder, "cache", 4, 6)).toBeNaN();
  });
});
