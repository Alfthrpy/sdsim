# ADR 0006 — Service model: two-moment service time, `miss` outcome, queue limit as the concurrency limit

- **Status:** accepted by delegation (the owner handed the build to the agent; the owner will check when the build is done)
- **Date:** 2026-12-08
- **Ticket:** S-022

## Context

The PLAN row for S-022 says "gamma service, queue bound, FIFO/LIFO, concurrency limit, fan-out; downstream calls in edge order until one answers". Building it showed three places where the row and the engine disagree or leave a choice open. The independent reviews of S-022 asked that each is recorded.

## Decisions

1. **Service time is built from its mean and coefficient of variation, not from a gamma distribution.** `meanCvSampler` uses exponential draws only: exponential at cv 1, an Erlang mixture below 1, a two-phase hyperexponential with balanced means above 1. *Reason:* spike A made the engine's logarithm deterministic across Node and Chromium (`rng/log.ts`), and gamma sampling needs more transcendental functions that are not bit-identical across V8 versions (lint bans them); the mean-value results the labs use (Pollaczek-Khinchine) depend only on the first two moments. *Consequence:* **the tail of a service time with cv other than 1 depends on this construction**, not on any real distribution: the p99 of a node with `service_cv` other than 1 is illustrative. A lab that sets `service_cv` away from 1 must target the mean, utilization or goodput, not p99. The smallest cv is 0.2 (deterministic service, M/D/1, is not reachable).
2. **`queue_limit` is the concurrency limit.** The PLAN row and `docs/lab-matrix.md` (`load-shedding`) name "concurrency limit" and "queue bound" as two knobs. For one pool of slots the number of requests inside the node is at most `slots + queue_limit`, so two parameters would be one knob written twice. The catalog has `queue_limit`; a lab that wants the "concurrency limit" teaches it by editing `queue_limit` (the lab text says what it means). `queue_limit` 0 means no waiting room.
3. **`Outcome` gains `miss`.** ADR 0003 #4 lists the answers `ok`, `error` and `rejected`. A look-aside cache needs a fourth: "I do not have it, ask the next edge". `miss` is not a failure and is not counted as one. The api-server's `until-answer` walk continues past a `miss` and stops at any other answer. A downstream `error` or `rejected` makes the api-server answer `error`; there is no fallback to the next edge.
4. **Open, for S-024 (cache):** whether a cache that is overloaded or failing answers `miss` (so its callers fall through to the database, the classic stampede) or `error`. With the default above, "cache down" means "request errors" unless the cache component chooses to answer `miss`; the cache-failure and metastable labs depend on that choice.
5. **Open, for S-023b (edge policies):** the api-server calls its downstream with `call`; timeouts, retries and breakers must wrap that call from the edge, and S-023b defines the hook.

## Consequences

- `docs/model/api-server.md` states these choices; `docs/api.md` lists `miss` and `callMany`.
- The honesty label `modeled` on `service` and `api-server` covers the queueing structure the oracle tests check. It does not cover a thread blocked on a **finite** downstream pool, nor the assumption that all instances share one line: S-107 checks the first against an exact solution and decides how the second is labelled.
