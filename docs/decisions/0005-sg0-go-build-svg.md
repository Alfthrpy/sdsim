# ADR 0005 — SG0: go, build our own engine, SVG topology, 15-lab list

- **Status:** accepted
- **Date:** 2026-12-07
- **Ticket:** S-007 (`owner: human`). The owner delegated it to the agent in chat on 2026-12-07 and asked for the recommendation in the one-page summary to be followed. The agent decided; the owner will check the result.

## Decision

1. **GO** for the simulator track (SG0, PLAN section 7). Basis: A1 to A3 pass, A5 passes on the reference laptop, A6 passes at p95 (`docs/spikes/A.md`).
2. **OD-7: build our own engine.** No engine is adopted or forked (`docs/spikes/D.md`: neither candidate has per-component honesty labels with evidence ids, descriptors, or open registration, which ADR 0003 #1 requires). Ideas are borrowed, code is not.
3. **OD-8: topology is hand-written SVG.** React Flow is not used (`docs/spikes/C.md`: 61 KB less to load, no attribution link below the touch target, lower synchronous update cost). Revisit only if a real topology outgrows hand-laid-out SVG.
4. **D8 and D11** (seeded RNG with fixed-seed replay; rule-based grading, no LLM) stay confirmed (OD-6, ADR 0003 #14).
5. **OD-4: the v1 lab list is the 15-lab list of `docs/lab-matrix.md`.** The six open questions of section 8 of the matrix are answered as the matrix recommends:
   - approve the 15 labs (15 owners, 4 merges, 5 `lab` removals, 1 deferral);
   - `rate-limiting` merges into `load-shedding` as a token-bucket target;
   - `timeouts` and `retry-backoff-jitter` are two labs;
   - the two thin labs (`load-shedding`, `consistency-models`) are kept for now and revisited when S4 is planned;
   - `percentiles-tail-latency` stays quiz-only;
   - `capacity-headroom` is deferred.

   Unit 0 stays as OD-5 says (one lab, `single-machine-limits`, threads and pool only; `connection-pooling` secondary; no lab for `indexes-query-basics`). This does not block early access; the edits to `sdlab` `concepts.yaml` are proposals for an `sdlab` session (PLAN 10.4).

## What was and was not measured

| Criterion | Result | Where |
| --- | --- | --- |
| A1 oracles (M/M/1, M/M/c, M/D/1, M/G/1, tandem) | pass | spike A |
| A2 Little's law within 2% | pass | spike A |
| A3 same hash in Node and in a Chromium Worker | pass, after replacing `Math.log` with a deterministic logarithm | spike A |
| A4 at least 5 M events/s on Node | **not met by the M/M/c models** (3.0 callbacks, 2.7 generators; the bare kernel does 5.1) | spike A |
| A5 grading 5 seeds of 5 M events in 5 s or less (desktop Chrome, reference laptop) | pass: 2.6 to 2.7 s. The 4x throttle case is not measurable with Workers; the arithmetic bound is about 11 s against 15 s | spike A |
| A6 snapshot at most 4 ms main thread | pass at p95 (1.1 ms; 2.0 ms at 4x throttle); a first frame once took 10.8 ms | spike A |

All numbers come from one laptop (Intel i5-10300H) in Chromium headless. Not measured: any phone, Firefox, WebKit, and a lab-shaped model (the caching lab, S-070).

## Conditions and what happens when they fail

- **No phone measurement exists.** S-008 (the owner's phone and laptop record) was not done before this decision; the owner chose to go ahead. `S-007` no longer depends on `S-008`; `S-008` stays open and the phone is measured at BG1 (`S-071`) and on the deployed site. If grading on the phone exceeds the 15 s budget at BG1, the fallbacks of MP 9 apply in this order: lower the event budget per seed, then precomputed parameter grids (static JSON).
- **A4 is missed.** It is not a condition of GO (MP 9). The cheap levers are fewer events per seed and profiling the component code when it exists (S-022). Perf budgets become tests in S-040.
- **The reference laptop is assumed** to be the machine in PLAN section 13 item 2; the owner should confirm the model in S-008.

## Consequences

- S-015 and S-020 become ready (their only open dependency was S-007). The caching vertical slice (S2) can start.
- PLAN OD-4, OD-7 and OD-8 become decided.
- S-011 (lab matrix, `review: human`) is closed by the OD-4 decision.
