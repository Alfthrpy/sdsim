---
id: S-024
title: "Cache component"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-022, S-023a]
estimate: 2
outputs:
  - packages/components/cache
  - docs/model/cache.md
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-024. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Reads request key, LRU capacity (capacity_pct of traffic.keys), TTL, look-aside and read-through from topology, coalescing; emergent hit ratio; V4(d); LRU only.

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above (V4(d) is the exception: not met, follow-up S-109)
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Result.** `cache` component (`packages/components/src/cache`, listed in `curated`), `docs/model/cache.md`, oracle and behavior tests in `packages/components/test/cache.test.ts`.

**Design decisions** (details in `docs/model/cache.md`):
- The cache stores keys, not values: no staleness, no invalidation (ADR 0003 #4 leaves the write path open). Writes go around it.
- `mode` (`look-aside` default, `read-through`) is a parameter and must match the topology. Look-aside: the cache answers `miss`; after a later edge answers a read `ok`, the api-server offers the value back to the nodes that said `miss` (`Request.fill`, a spawned process). Read-through: the cache fetches from its own edges and stores.
- Coalescing (`coalesce`, read-through only) uses a new engine primitive `Gate` (single flight): parked waiters resume in order, each as its own event; `env.gate(name)` registers it with `Network.leaks()`; the lint rule that bans `new Pool` in components bans `Gate` too. In look-aside the cache never sees the fetch, so `coalesce` has no effect there (documented and tested).
- Concurrent look-aside misses each store, and each store restarts the TTL (as `SET EX` does); the closed form `lT/(1+lD+lT)` is therefore only first-order in `lD`, and the test checks the long-fetch case against a separate plain one-key reference instead.
- ADR 0006 open point 4 (does a failing cache answer `miss`?) is not decided: this cache has no failure mode (documented as a limit).

**For sdlab / later tickets:** `caching-basics/lab.yaml` still has `keys` and `skew` on the cache node (R24) and a cache `mode` that must match the edges. The lab passes `capacity_pct` 0 to 50 and `ttl_s` 0 to 600; ttl 0 and capacity 0 mean nothing is ever kept. S-030a (`cache-flush`) can empty the store; the cache has no method for it yet.

**V4(d):** not met. The model review read HotOS '21 section 2.2 (V4(d) in PLAN section 8): a lost look-aside cache stays empty because the application's timeout marks slow queries failed and nothing is stored. This component fills on every later `ok` even after a timeout, so it would recover where the paper's system does not. `V1.cache.cold-start` is a healthy warm-up curve, not V4(d). Follow-up: S-109 (needs S-030a and the timeout-and-fill decision in S-023b); BG1 (S-071) needs it. `cache_hit_ratio` is declared in the descriptor and computed by `cacheHitRatio`, but no run result emits it yet (S-108).

**Review:** code-reviewer and model-reviewer, pass with minor fixes; applied: exact capacity rounding (`pct * keys / 100`), 10 seeds for the oracles, 30 for the cold start, leak and gate-reuse tests, golden hashes, doc fixes (fill id, `Request.fill` contract, `cache_hit_ratio` wording, limits, lab-author note).
