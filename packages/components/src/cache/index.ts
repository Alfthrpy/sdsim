import {
  call,
  type Command,
  hold,
  reply,
  type ComponentModule,
  type Gate,
  type Outcome,
  type Recorder,
  type Request,
} from "@sdsim/engine";

/** One miss being fetched in a read-through cache: whoever came second waits on `gate` for `outcome`. */
interface Flight {
  readonly gate: Gate;
  outcome: Outcome;
}

/**
 * The cache (G1): a bounded LRU store of keys with a time to live, placed in front of a slower source.
 *
 * It stores keys, not values: a lookup is a hit if the key is held and has not expired. Capacity is
 * `capacity_pct` of the run's `traffic.keys` (rounded down); when a key is stored in a full cache the least
 * recently used key is dropped. A hit refreshes the key's recency, not its expiry: the time to live runs from
 * the moment the value was stored.
 *
 * How a miss is served comes from `mode` and the topology (ADR 0003 #4):
 * - `look-aside`: the cache answers `miss` and the caller (the api-server) asks its next edge. When that edge
 *   answers a read, the api-server offers the value back (`Request.fill`) and the cache stores it. The cache
 *   has no edge of its own.
 * - `read-through`: the cache calls its own downstream edges in order until one answers, stores the value and
 *   answers `ok` itself. With `coalesce` on, reads of a key that is already being fetched wait for that fetch
 *   instead of starting another (single flight). In look-aside the cache never sees the fetch, so there is
 *   nothing to merge there and `coalesce` has no effect.
 *
 * Writes go around the cache in both modes: they are not looked up, never stored and do not invalidate. What
 * a cache returns after a write (staleness) is not modeled.
 *
 * `hit_ms` is a fixed cost per lookup with no queue and no limit on concurrent lookups: the cache never
 * saturates here. How a real cache degrades (memory pressure, network, many clients) is not modeled.
 *
 * Counters (owner = node id): `hits`, `misses` (this request had to be served by the source), `coalesced` (a
 * read that waited for another request's fetch), `fills` (keys stored), `evictions`. A failing fetch is not
 * stored; whether an overloaded cache answers `miss` is ADR 0006 open point 4 and is not modeled: this cache
 * never fails.
 */
export const cache: ComponentModule = {
  descriptor: {
    kind: "component",
    id: "cache",
    label_key: "component.cache",
    description_key: "component.cache.description",
    parameters: [
      {
        id: "mode",
        label_key: "param.mode",
        kind: "enum",
        unit: "none",
        values: ["look-aside", "read-through"],
        default: "look-aside",
      },
      {
        id: "capacity_pct",
        label_key: "param.capacity-pct",
        kind: "number",
        unit: "percent",
        min: 0,
        max: 100,
        default: 10,
      },
      {
        id: "ttl_s",
        label_key: "param.ttl-s",
        kind: "number",
        unit: "s",
        min: 0,
        max: 86_400,
        default: 60,
      },
      {
        id: "hit_ms",
        label_key: "param.hit-ms",
        kind: "number",
        unit: "ms",
        min: 0,
        max: 1000,
        default: 1,
      },
      {
        id: "coalesce",
        label_key: "param.coalesce",
        kind: "boolean",
        unit: "none",
        default: false,
      },
    ],
    metrics: [
      {
        id: "throughput_rps",
        label_key: "metric.throughput-rps",
        unit: "rps",
        aggregates: ["mean"],
      },
      {
        id: "attempt_error_rate",
        label_key: "metric.attempt-error-rate",
        unit: "fraction",
        aggregates: ["mean"],
      },
      {
        id: "in_flight",
        label_key: "metric.in-flight",
        unit: "count",
        aggregates: ["mean", "max"],
      },
      { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean", "p99"] },
      {
        id: "cache_hit_ratio",
        label_key: "metric.cache-hit-ratio",
        unit: "fraction",
        aggregates: ["mean"],
      },
    ],
    honesty: {
      label: "modeled",
      evidence: [
        "V1.cache.lru-uniform",
        "V1.cache.che-zipf",
        "V1.cache.ttl-cycle",
        "V1.cache.cold-start",
        "V1.cache.coalescing",
      ],
    },
  },
  create: (env) => {
    const { kernel, recorder } = env;
    const readThrough = env.params["mode"] === "read-through";
    const capacity = Math.floor(((env.params["capacity_pct"] as number) * env.traffic.keys) / 100);
    const ttl = env.params["ttl_s"] as number;
    const lookupS = (env.params["hit_ms"] as number) / 1000;
    const coalesce = readThrough && env.params["coalesce"] === true;
    const probe = recorder.node(env.id, 1);
    const hits = recorder.counter(env.id, "hits");
    const misses = recorder.counter(env.id, "misses");
    const coalesced = recorder.counter(env.id, "coalesced");
    const fills = recorder.counter(env.id, "fills");
    const evictions = recorder.counter(env.id, "evictions");

    // key -> the time it expires. A Map keeps insertion order, so the first key is the least recently used.
    const held = new Map<number, number>();
    const flights = new Map<number, Flight>();
    // A gate per fetch in flight, reused once its waiters were resumed (the count is the most fetches at once).
    const spare: Gate[] = [];
    let gatesMade = 0;
    const takeGate = (): Gate => spare.pop() ?? env.gate(`flight-${gatesMade++}`);

    const lookup = (key: number, now: number): boolean => {
      const expires = held.get(key);
      if (expires === undefined) return false;
      held.delete(key);
      if (expires <= now) return false;
      held.set(key, expires); // most recently used
      return true;
    };
    const store = (key: number, now: number): void => {
      if (capacity < 1 || ttl <= 0) return;
      if (!held.delete(key) && held.size >= capacity) {
        const oldest = held.keys().next();
        if (!oldest.done) {
          held.delete(oldest.value);
          evictions.add(now);
        }
      }
      held.set(key, now + ttl);
      fills.add(now);
    };

    /** Ask the downstream edges in order until one answers; `miss` means "ask the next". All-miss is an error. */
    function* fetch(request: Request): Generator<Command, Outcome, Outcome> {
      for (const target of [...env.downstream]) {
        const result: Outcome = yield call(target, request);
        if (result !== "miss") return result === "ok" ? "ok" : "error";
      }
      return "error";
    }

    return function* (request) {
      if (request.fill === true) {
        // The caller found the value elsewhere (look-aside): store it. Free and instant.
        store(request.key, kernel.now);
        yield reply("ok");
        return;
      }
      const arrived = kernel.now;
      probe.arrive(arrived);
      let outcome: Outcome;

      if (request.write === true) {
        // Around the cache: not looked up, not stored, nothing invalidated.
        outcome = readThrough ? yield* fetch(request) : "miss";
      } else if (lookup(request.key, arrived)) {
        hits.add(arrived);
        yield hold(lookupS);
        outcome = "ok";
      } else if (!readThrough) {
        misses.add(arrived);
        yield hold(lookupS);
        outcome = "miss";
      } else {
        const flight = coalesce ? flights.get(request.key) : undefined;
        if (flight !== undefined) {
          coalesced.add(arrived);
          yield flight.gate.wait();
          outcome = flight.outcome;
        } else {
          misses.add(arrived);
          const own: Flight | undefined = coalesce
            ? { gate: takeGate(), outcome: "error" }
            : undefined;
          if (own !== undefined) flights.set(request.key, own);
          yield hold(lookupS);
          outcome = yield* fetch(request);
          if (outcome === "ok") store(request.key, kernel.now);
          if (own !== undefined) {
            own.outcome = outcome;
            flights.delete(request.key);
            own.gate.open();
            spare.push(own.gate);
          }
        }
      }

      const done = kernel.now;
      probe.finish(done, done - arrived, outcome === "error" ? "error" : "ok");
      yield reply(outcome);
    };
  },
};

/** Share of reads, in the whole buckets of [from, to), that the cache answered from what it held. NaN if no read arrived. */
export function cacheHitRatio(recorder: Recorder, id: string, from: number, to: number): number {
  const hit = recorder.counter(id, "hits").sum(from, to);
  const all =
    hit +
    recorder.counter(id, "misses").sum(from, to) +
    recorder.counter(id, "coalesced").sum(from, to);
  return all === 0 ? Number.NaN : hit / all;
}
