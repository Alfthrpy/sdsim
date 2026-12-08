# Model: `cache`

Status: S-024. Honesty label: **modeled** for what the cache does with keys: a bounded LRU store with a time to live, a hit ratio that follows from the workload and the settings and is not a parameter. The oracles below are closed forms for LRU under independent requests (exact for uniform keys, Che's approximation for skewed keys), for the time-to-live cycle of one key, for the cold start, and for single-flight coalescing. The numbers a learner sets (`hit_ms`, the size of the keys) are illustrative. What is **not** modeled is listed under Limits: no values (so no staleness), no invalidation on writes, no cache failure or overload, no other eviction policy, no distributed cache.

## What it does

The cache stores **keys**, not values. A lookup is a **hit** if the key is held and `now < stored_at + ttl_s`, otherwise a **miss**. Capacity is `floor(capacity_pct / 100 x traffic.keys)` keys: the cache is sized as a share of the workload's key space (ADR 0003 #3, R24). When a key is stored in a full cache the least recently used key is dropped (`evictions`). A hit makes the key the most recently used and does **not** extend its time to live; storing a key that is already held restarts its time to live (as `SET key value EX ttl` does) and makes it the most recently used. Expired keys are dropped when they are looked up; until then they occupy a slot. `capacity_pct` 0 or `ttl_s` 0 means nothing is ever kept.

Each lookup costs `hit_ms` (hit or miss; a read that coalesces onto another's fetch pays none, a look-aside write none) with no queue and no limit on concurrent lookups: the cache never saturates in this model.

### Two modes (the topology decides who fetches)

| Mode | Edges | A miss |
| --- | --- | --- |
| `look-aside` (default) | `app -> cache`, `app -> db` | The cache answers `miss`. The api-server asks its next edge. When a **read** is answered `ok` by a later edge, the api-server **offers the value back** to every earlier node that answered `miss` (`Request.fill`, a process of its own: the client does not wait for it, nothing is held meanwhile) and the cache stores the key at that instant. A write, a failed read, or a request nobody answered is never offered back. |
| `read-through` | `app -> cache`, `cache -> db` | The cache calls its own edges in order until one answers (`miss` means "ask the next"; all `miss` is an `error`), stores the key if the answer is `ok`, and answers `ok`. Any other answer is an `error` and nothing is stored. |

The mode is a parameter and the topology must match it (`read-through` needs an edge out of the cache; with none, every miss is an `error`). A check that the two agree is a validator rule that belongs to contract generation (S-010b).

### Coalescing (`coalesce`, read-through only)

With `coalesce` on, a read of a key that is already being fetched does not fetch again: it **waits** for the first fetch and gets its answer (single flight, `Gate` in the engine). If the fetch fails, every waiter gets `error` and nothing is stored. With it off (the default) every miss fetches on its own, which is the stampede. In look-aside the cache never sees the fetch, so there is nothing to merge and the parameter has no effect.

### Writes

A write is not looked up, never stored and **does not invalidate**: look-aside answers `miss` at once (the api-server then writes to the db); read-through forwards it to its edges and answers what they answered. After a write the cache keeps serving the key it held. Because values are not stored, nothing can be stale: **staleness is not modeled** (ADR 0003 #4 leaves the write path open until the staleness lab is specified).

### Counters (owner = node id)

| Name | Counts |
| --- | --- |
| `hits` | reads answered from what the cache held |
| `misses` | reads the source had to serve (look-aside: every miss; read-through: the request that fetches) |
| `coalesced` | reads that waited for another request's fetch (counted at arrival) |
| `fills` | keys stored (including refreshes of a held key) |
| `evictions` | keys dropped to make room |

`cacheHitRatio(recorder, id, from, to)` is `hits / (hits + misses + coalesced)` over the whole buckets of `[from, to)`: the share of reads answered from the key store (a coalesced read waited for a fetch, did not find its key held, and is counted with the misses). This is the value of the contract metric `cache_hit_ratio`; the metric id is declared in the descriptor, but nothing emits it in a run result yet: wiring it and checking ids against the lab specs is S-108. The node's own series (`arrivals`, latency, `in_flight`) count lookups and writes only, never fills.

## Parameters

| Parameter | Range | Default | Note |
| --- | --- | --- | --- |
| `mode` | `look-aside`, `read-through` | `look-aside` | see above |
| `capacity_pct` | 0 to 100 | 10 | percent of `traffic.keys`, rounded down |
| `ttl_s` | 0 to 86400 | 60 | seconds a key is valid after it is stored |
| `hit_ms` | 0 to 1000 | 1 | cost of a lookup |
| `coalesce` | boolean | false | read-through only |

`keys` and `skew` are **not** cache parameters: they belong to `traffic` (R24). `sdlab`'s `caching-basics/lab.yaml` still carries them on the cache node and has to move them.

## For components that sit next to the cache

- A component that builds a new request must copy `key`, `write` and `fill` (the db note about `write` applies here too).
- The api-server is the only thing that fills a look-aside cache. A cache behind a node that is not an api-server (a `service`) is not filled.

## Limits (what is not in this version)

- **No values, no staleness, no invalidation.** Whether a read returned an old value, and how long it stays old, is the second caching lab (`docs/lab-matrix.md`) and S-025c.
- **The cache never fails.** ADR 0006 open point 4 (does an overloaded or failed cache answer `miss`, so the callers fall through to the db, or `error`?) is **not decided here**: this cache has no failure mode. The cache-down and metastable labs need that decision.
- **No other eviction policy, no TTL jitter, no background refresh, no negative caching, no size in bytes** (the capacity is a count of keys).
- **No multi-node or two-tier cache**: two caches in a chain would work through the edges, but only a look-aside chain of one cache is tested.
- **A timeout does not stop a fill.** The api-server has no timeout on its edges and abandoned work completes (MP 4.2), so a read the client gave up on still fills the cache when the db finally answers. In HotOS '21 section 2.2 the application's timeout marks such a query failed and nothing is stored, which is what keeps the cache empty during a metastable failure. **That sustaining effect is not reproduced** (S-109, after S-023b decides whether a timed-out call skips the fill); a cache-loss lab that depends on it must stay `illustrative` or wait.
- **A fill is free and instant**, and it lands when the api-server hears the db's answer, before the client is answered. A real client may store later (or never, on a crash between read and store).
- **Concurrent look-aside misses each fetch and each store**, and each store restarts the time to live, so with a long fetch the cache holds on a little longer than `ttl_s` after the first store (checked against a plain reference below). Real caches that use `SET ... NX` or take a lock behave differently.
- **`hit_ms` is a constant**; its default of 1 ms is illustrative and no source is claimed for it.

## For lab authors

With staleness not modeled and capacity and time to live free to raise, the best answer to any "protect the db" target is the maximum of both, at no cost: the lab teaches that a long TTL is free. A lab on this cache needs a constraint the model does carry (a memory limit on `capacity_pct`, as `caching-basics` has) or a capped range, and the second caching lab (staleness) needs the write path first.

## Evidence (`packages/components/test/cache.test.ts`)

| Evidence id | Oracle |
| --- | --- |
| `V1.cache.lru-uniform` | Uniform keys (skew 0), 1000 keys, no expiry, capacity 5%, 20% and 50% on ten seeds: with independent requests a full LRU holds a uniformly random subset, so the hit ratio equals the capacity share; within 0.01 absolute over 120 s |
| `V1.cache.che-zipf` | Zipf keys (skew 1 at capacity 10% and 30%, skew 0.7 at 20%): the hit ratio against Che's approximation for LRU under independent requests, within 0.015 absolute on ten seeds. Che's formula is an approximation, not an exact result, so the tolerance is wider than for uniform keys. More skew and more capacity both hit more |
| `V1.cache.ttl-cycle` | One key at a time, capacity 100%: hit ratio `lT / (1 + lD + lT)` for per-key rate `l`, time to live `T`, fetch time `D`, within 0.01 absolute, for `lD` of at most 0.1 (exact only to first order in `lD`; this is all the closed form proves). For `lD` = 0.5 the formula is **not** the oracle, and what the model does there is a modeling choice (a store restarts the time to live) checked against a plain reference that restates it, not against an independent derivation: the model is compared with a plain one-key reference written separately (every miss stores its value `D` later and a store restarts the time to live), within 0.01, and the reference is above the formula by more than 0.02. `ttl_s` 0 and `capacity_pct` 0 never hit |
| `V1.cache.cold-start` | Empty cache that holds everything, no expiry, fetch landing at once: a request at time `t` hits exactly when its key was asked for before, so the expected hit ratio is `sum p_i (1 - exp(-lambda p_i t))`; five windows between 0 and 40 s on 30 seeds, within 0.02 absolute (the first window has about 0.003 standard error over 30 seeds), and the ratio rises window after window. This is a warm-up curve of a healthy cache. It is **not** V4(d): V4(d) is HotOS '21 section 2.2, where a lost cache stays empty because the db is too slow to fill it. That reproduction is S-109 and is not met |
| `V1.cache.coalescing` | Read-through, one key, `l` 100 per second, `T` 2 s, `D` 0.5 s: with coalescing the source sees one fetch per cycle, `1 / (T + 1/l + D)` per second, within 5% on ten seeds; without it the source sees more than five times as many fetches (every miss fetches, counters agree with the source's arrivals; the size of the factor depends on the spread of the fetch time and is not claimed). A failing fetch fails every waiter, stores nothing and parks no one |

Combinations with only behavior tests and no closed form: a read-through hit ratio, an LRU under a tight capacity together with a short time to live (expired keys keep their slot until looked up), and coalescing together with eviction.

Behavior tests with exact times (no statistics) cover the lookup rules above: expiry at exactly `stored_at + ttl_s`, hits not extending the time to live, LRU order and its refresh by a hit, capacity rounding, refreshing a held key without eviction, writes, and fills not counting as arrivals. `behavior.test.ts` covers the api-server's fill-back, and `gate.test.ts` in the engine covers the `Gate`.
