# ADR 0005 — SG0: go, build our own engine, SVG topology, 15-lab list

- **Status:** accepted by delegation; the owner will check it when this PR is merged
- **Date:** 2026-12-07
- **Ticket:** S-007 (`owner: human`). On 2026-12-07 the agent asked the owner which `owner: human` tickets to hand over, and the owner chose "S-007: putuskan SG0", described as: the agent decides GO, build, SVG, the 15-lab list (OD-4) and writes this ADR, and goes ahead even if the phone trial (S-008) is not done. The agent decided from the one-page summary it gave the owner in chat; no file holds that summary. `docs/workflow.md` says gates are decided by the owner; this decision is valid because the owner delegated it, and S-011 (`review: human`) stays in `review` until the owner confirms.

## Decision

1. **GO** for the simulator track (SG0, PLAN section 7), on A1 to A3 and the desktop half of A5. A6 passes at p95 (`docs/spikes/A.md`). The 4x-throttle half of A5 was not measured and the precompute fallback was not built, so GO rests on a desktop margin of about 2x; the cost of being wrong is the cheap fallbacks below.
2. **OD-7: build our own engine.** No engine is adopted or forked (`docs/spikes/D.md`: neither candidate has per-component honesty labels with evidence ids, descriptors, or open registration, which ADR 0003 #1 requires). Neither engine was run: the comparison is by reading their code and documentation, and D1 to D6 are the spike's own criteria, not mapped to the master plan's. Ideas are borrowed, code is not.
3. **OD-8: topology is hand-written SVG.** React Flow is not used (`docs/spikes/C.md`: 61 KB less to load, no 50 x 14 px attribution link of its own that is below the 44 px touch target, lower synchronous update cost; redraw latency showed no difference). Caveats: tested only with a stand-in model, a hard-coded four-node layout, and no phone (the C2 trial was not run). The v1 labs need larger topologies (load balancer with several servers, replicas, shards, queue and workers). Checkpoint: revisit before S-083 or the first lab with more than six nodes.
4. **D8 and D11** (seeded RNG with fixed-seed replay; rule-based grading, no LLM) stay confirmed (OD-6, ADR 0003 #14).
5. **OD-4: the v1 lab list is the 15-lab list of `docs/lab-matrix.md`.** The six open questions of section 8 of the matrix: five are answered as the matrix recommends; question 4 had no recommendation and is decided here:
   - approve the 15 labs (15 owners, 4 merges, 5 `lab` removals, 1 deferral);
   - `rate-limiting` merges into `load-shedding` as a token-bucket target. None of its four objectives is practised by that lab (matrix section 2), so `sdlab` validation will count it as covered while the lab practises none of them; the lab must say so, or the concept loses `lab` instead, and the `sdlab` session decides which;
   - `timeouts` and `retry-backoff-jitter` are two labs;
   - the two thin labs (`load-shedding`, `consistency-models`) are kept for now and revisited when S4 is planned;
   - `percentiles-tail-latency` stays quiz-only;
   - `capacity-headroom` is deferred: `lab` is removed from its `formats` in `sdlab` now (matrix section 1).

   Unit 0 stays as OD-5 says (one lab, `single-machine-limits`, threads and pool only; `connection-pooling` secondary; no lab for `indexes-query-basics`). This does not block early access; the edits to `sdlab` `concepts.yaml` are proposals for an `sdlab` session (PLAN 10.4).

## What was and was not measured

| Criterion | Result | Where |
| --- | --- | --- |
| A1 oracles (M/M/1, M/M/c, M/D/1, M/G/1, tandem) | pass | spike A |
| A2 Little's law within 2% | pass | spike A |
| A3 same hash in Node and in a Chromium Worker | pass, after replacing `Math.log` with a deterministic logarithm | spike A |
| A4 at least 5 M events/s on Node | **not met by the M/M/c models** (3.0 callbacks, 2.7 generators; the bare kernel does 5.1) | spike A |
| A5 grading 5 seeds of 5 M events in 5 s or less (desktop Chrome, reference laptop) | desktop part passes: 2.6 to 2.7 s (an earlier run gave 1.9 to 2.1 s). The 4x throttle part is **not measured** (CDP throttling does not slow Workers); the arithmetic bound is about 11 s against 15 s and assumes linear scaling. The precompute fallback was not built | spike A |
| A6 snapshot at most 4 ms main thread | pass at p95 (1.1 ms; 2.0 ms at 4x throttle); throttled max 3.9 ms; a first frame once took 10.8 ms. The snapshot is a stand-in and raster cost is not included | spike A |

All numbers come from one laptop (Intel i5-10300H) in Chromium headless. The spike authors could not read the master plan's definitions of A1 to A6; the table follows the definitions repeated in `docs/PLAN.md` 9.4 and the master plan text as read for this ADR. Not measured: any phone, Firefox, WebKit, and a lab-shaped model (the caching lab, S-070).

## Conditions and what happens when they fail

- **No phone measurement exists.** S-008 (the owner's phone and laptop record) was not done before this decision; the owner chose to go ahead. S-007 no longer depends on S-008, and S-008 stays open. The first phone check is the I0 demo page (S-062, PLAN 7.1), then BG1 (S-071, whose done criteria now include grading time on the phone). The phone budget for the caching lab is 5 s (PLAN 9.4); 15 s is the throttled-laptop budget. If grading on the phone is over 5 s, the fallbacks of MP 9 apply in this order: lower the event budget per seed, then precomputed parameter grids (static JSON).
- **A4 is missed.** It is not a condition of GO (MP 9). The lever for events per second is profiling the component code when it exists (S-022); fewer events per seed helps grading time (A5), not A4. S-040 asserts the 5 M events/s figure only after that profiling, or records a revised budget with its reason.
- **The reference laptop is assumed** to be the machine in PLAN section 13 item 2; the owner records its model in S-008, which must be done before S-040 asserts perf budgets.

## Consequences

- S-015 and S-020 become ready (their only open dependency was S-007). The caching vertical slice (S2) can start.
- PLAN OD-4, OD-7 and OD-8 become decided.
- S-011 (lab matrix, `review: human`) stays in `review` until the owner confirms the decision.
- The `sdlab` edits of `docs/lab-matrix.md` section 7 are proposals for an `sdlab` session; the text there says "decided by delegation, ADR 0005".
