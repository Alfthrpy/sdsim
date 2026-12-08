---
id: S-022
title: "Service node and api-server"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-020, S-015]
estimate: 2
outputs:
  - packages/components/src/service
  - packages/components/src/api-server
  - packages/components/src/server.ts
  - docs/model/api-server.md
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-022. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Slots, gamma service, queue bound, FIFO/LIFO, concurrency limit, fan-out; sync-call slot holding; downstream calls in edge order (ADR 0003 #4); V1 oracles.

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Engine additions** (all with tests in `packages/engine/test/s022-engine.test.ts`, rows in `docs/api.md`):

- `Pool(kernel, capacity, order)`: `fifo` (default) or `lifo`.
- `Outcome` gains `miss` ("not here, ask the next edge", not a failure) with log types `replyMiss` 8 and `handoffMiss` 9 appended; the golden hash is unchanged.
- `callMany(nodes, request, need)`: fan-out command; waits for `need` `ok` answers or all answers; does not cancel the rest.
- `meanCvSampler(mean, cv, rng)`: exponential, Erlang mixture (cv below 1) or hyperexponential (cv above 1); two moments only.
- `NodeEnv.recorder` and `NodeEnv.pool(name, capacity, order)`; `Network.recorder` and `Network.leaks()`. Pools made through the env are what `leaks()` reports (one line per pool, prefixed with the node id).

**Components** (`packages/components`, depends on `@sdsim/engine`): `service` and `api-server` share one behavior (`src/server.ts`): slot, sampled service time, synchronous downstream while holding the slot (`until-answer` in edge order, or `fan-out`), rejection when the line is full. Model, parameters and the choices the numbers depend on: `docs/model/api-server.md`.

**Decisions**

- No separate concurrency-limit parameter: `queue_limit` plus the slot count already is that limit.
- Time is simulated seconds; `_ms` parameters are converted in `server.ts` only.
- A node never records `timeout`: client timeouts do not cancel node work (MP 4.2).
- `rejected` downstream and `error` downstream both make the api-server answer `error` (a node has no fallback; retries and breakers are edge policies).
- `queue_age` is **not** recorded: it needs a sampling rule (S-106). `docs/model/api-server.md` says so.
- The contract gets new i18n keys only (`component.service`, `param.servers`, `param.service-cv`, `param.queue-limit`, `param.discipline`, `param.downstream`); `contract/CHANGELOG.md` lists them.
- Ticket outputs were written as `packages/components/{service,api-server}`; the PLAN layout puts components under `src/`, so the files are in `packages/components/src/`.

**Evidence** (`packages/components/test/oracles.test.ts`, seeds 1 to 10, 30000 requests each, pooled mean within 2%): M/M/1 (mean, p99, utilization, Lq, Little), M/M/4 Erlang C, P-K at cv 0.5/1/2, M/M/1/K blocking, Erlang B, LIFO keeps the mean and lengthens the tail, `instances x threads` is one pool, sync-call holding as M/G/1, until-answer tandem, fan-out `H_k`. Evidence ids are `describe` titles and `descriptors.test.ts` checks the descriptors cite only existing ones. A single seed at cv 2 can be 14% off the P-K mean (heavy tail), so that case checks 3% pooled and 20% per seed; the other cases check 10% per seed or less.

**Not covered**: threads blocked on a finite downstream pool (no closed form; needs the Ciw cross-check, V3) and deterministic service (the smallest cv is 0.2).

**Reviews** (independent subagents, both "pass with minor fixes"; all findings applied or ticketed):

- Fixed: a request refused at the door no longer raises `in_flight` (new `NodeProbe.shed`; the max stayed 1 too high); `callMany` snapshots its node list; `api.md` rows (`Outcome`, `LogType`, queue_age pointer, `Network` recorder argument); the pool `release` comment; descriptors now expose `attempt_error_rate` and `shed_rate` (new `NodeMetrics.shedRate`); `throughput_rps` caveat (rejected attempts count) in the model doc; lint bans importing `Pool` and `Station` in components (pools come from `env.pool`, so `Network.leaks()` sees them); Little's law no longer cited as evidence; extra tests: M/M/2/5 blocking, in-flight cap, rejected-downstream and miss-in-fan-out outcomes, no-edge api-server, LIFO with a bounded queue, LIFO and FIFO queues past 3000 waiters, a stuck downstream visible in `leaks()`, a pinned golden hash for a components run, the sampler at cv 0.2 and 1/sqrt(5), late `callMany` replies and a growing node list.
- Recorded: ADR 0006 (two-moment service time instead of gamma, so the p99 at cv other than 1 is illustrative; `queue_limit` is the concurrency limit; `miss`; open points for S-024 and S-023b); PLAN row and lab-matrix wording updated.
- Ticketed: S-106 (`queue_age`); S-107 (finite-pool blocking check against an exact solution, and the label for instance balancing). Until S-107, labs that rely on threads blocked on a finite pool should carry an assumption id.
- Not done, by choice: no cv 3 or 5 oracle (the single-seed noise at heavy tails makes the bar a tuning knob; the sampler's moments are checked directly and the tail is declared illustrative); no `first r of n` fan-out (add a ticket if `percentiles-tail-latency` keeps its lab); enum values and `param.servers`/`param.discipline` have no description keys (UI ticket).

New tickets: S-106 (`queue_age`), S-107 (honesty checks).
