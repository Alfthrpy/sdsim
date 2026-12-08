---
id: S-023a
title: "Client basic"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-022]
estimate: 1
outputs:
  - packages/components/src/client
  - docs/model/client.md
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-023a. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Rate schedule, open-loop Poisson, read/write mix, per-attempt timeout, censored latency; each request carries a key from a seeded Zipf stream (traffic.keys, traffic.skew, R24).

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Engine additions** (tests in `packages/engine/test/traffic.test.ts`, rows in `docs/api.md`): `Traffic` and `ResolvedTraffic` (the lab spec's traffic block with defaults), `Network` options `{ recorder?, traffic? }` and `NodeEnv.traffic`, `Request.write`, `zipfSampler(keys, skew, rng)` on a table of partial sums, and the internal `deterministicExp` and `inversePower` (no `Math.exp` or `Math.pow`, which are not bit-identical across engines). Pinned: the first 12 draws of a fixed stream.

**Client** (`packages/components/src/client`, `docs/model/client.md`): open-loop Poisson at a piecewise-constant rate, read/write mix, Zipf keys (separate seeded streams for arrivals, mix and keys), one timeout per request with the deadline as the censored latency, no cancellation of downstream work, outcomes recorded in the run's logical series. Parameters: `timeout_ms` 50 to 30000, `retries` 0 to 0 (S-023b widens it).

**Decisions**

- Traffic is not a client parameter: it comes from the lab spec's `traffic` block through `Network` and `NodeEnv.traffic`, so the cache can read `keys` too (ADR 0003 #3).
- A `schedule` entry is a step, not a ramp (a ramp is several steps); the PLAN row says "rate schedule" and the lab specs write `[{at_s, rate}]`, which both readings fit. Recorded in `docs/model/client.md`; sdlab should know.
- Defaults when `traffic` omits fields: `read_share` 1, `keys` 1000, `skew` 0.
- A reply at exactly the deadline is late.
- The client sends to its first edge only.
- The key table costs about 0.2 s at 1,000,000 keys; it is built per run.

**Reviews** (independent subagents, both "pass with minor fixes"; all findings applied or ticketed):

- Fixed: steps with equal `at_s` are allowed (the contract allows them; order is rule C13, ranges C04); `resolveTraffic` enforces the contract limits (rate 500, time 3600) and turns a malformed step into a `RegistryError`; traffic objects are frozen; the `Network` row of `docs/api.md`; the `exp.ts` accuracy statement (1e-14 for |y| <= 42, 1e-13 to -700; tested); browser specs for `deterministicExp`, `inversePower` and `zipfSampler` (Node equals Chromium, run locally with the preinstalled Chromium); the PLAN path and the "traffic ramp" wording; the contract schema describes `traffic.schedule` as steps, and `contract/CHANGELOG.md` lists it for sdlab; the wording about censoring (the latency alone is capped at the timeout; pair it with `error_rate`); the tie rule (equal in floating point).
- Added tests: the mean logical latency and mean in flight against E[min(W, T)]; the redraw at a step (0.05 to 200 rps); error and miss are failures, not shed; a 100 ms against a 2 s timeout (p99 falls, error rate rises); latency under shedding; the deadline tie with a node that holds exactly the timeout.
- Documented in `docs/model/client.md`: shed and fast-failed requests enter the logical latency near 0 s (MP 4.5 wording); Poisson is smooth; no retries yet; one timer event per request; one client per run.
- Ticketed: S-108 (metric ids and aggregates vs what lab specs reference; the latency-under-shedding protection).
- For the owner / sdlab: `caching-basics/lab.yaml` still has `keys` and `skew` on the cache node and none under `traffic` (R24 in `contract/CHANGELOG.md`); until sdlab moves them the client uses 1000 uniform keys. A `schedule` entry is a step (`[{0: 80}, {120: 160}]` jumps at 120 s); the four labs' graded windows start at 180 s, so their grades do not change.

**Evidence** (`packages/components/test/client.test.ts`): Poisson count and dispersion, schedule windows, read share, Zipf chi-square, censored timeout against M/M/1 closed forms (`1 - e^-1`, mean of `min(W, T)`), open loop under overload, golden hash.


New ticket: S-108.
