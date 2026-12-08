---
id: S-021
title: "Metrics recorder"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-020]
estimate: 1
outputs:
  - packages/engine/src/metrics
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-021. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

1 s buckets, log histogram (<=1% error), Little counters, per-logical-request accounting (MP 4.5).


Added by S-103: Also record per bucket and node: utilization, queue length, in-flight, completed, errors, timeouts, p50 and p99; per edge: requests per second (needed by the play replay, `docs/design/lab-flow.md` section 2).

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Built** (`packages/engine/src/metrics/`, `docs/api.md`)

- `histogram.ts`: `LogHistogram` over `BucketIndexer`: buckets from the exponent and top 7 mantissa bits of the double (integer shifts, no logarithm, so Node and Chromium agree); at most 0.4% relative error, inside the 1% of MP 4.5; nearest-rank quantiles; merge.
- `series.ts`: `Buckets` (1 s), `Counter`, `Gauge` (time-average and max per bucket, area for Little), `LatencySeries` (histogram per bucket, any window).
- `recorder.ts`: `Recorder`, `NodeProbe` (arrivals, completed, errors, timeouts, rejected, busy, queue length, queue age, in flight, latency), `LogicalProbe` (offered, goodput, failed, shed, latency over all logical requests, a timeout at its deadline), edge call counters, `amplification`, `little`, and `record()`: the per-bucket, per-node and per-edge series the Play replay needs (S-103 addition), as plain data.
- Metric definitions are those of MP 4.5 (offered, throughput, goodput, error rate, attempt error rate, p50/p95/p99, utilization, queue length and age, in flight, amplification). `cache_hit_ratio`, `replica_lag` and the others are component series built on `counter`/`gauge`; the components compute their own ratio from them (S-024 and later).

**Evidence** (`test/metrics.test.ts`, 10 fixed seeds x 40 000 customers, runs start empty and drain, so no warm-up is discarded; pooled means have a standard error near 0.4%)

- M/M/1 at rho 0.5 through the real runtime and the probes: Little's law is an identity here and is asserted to 1e-9 (it catches broken instrumentation, not a wrong model); the oracles are pooled L within 2% of rho/(1-rho), mean queue length within 3% of Lq = rho^2/(1-rho), mean latency within 2% of 1/(mu - lambda), utilization within 2% of rho, and p50, p95, p99 within 10% of ln(k)/(mu - lambda) (the PLAN 9.1 bar).
- M/M/4 at rho 0.8: utilization (busy over slots) within 2%, mean latency within 3% of the Erlang C value, queue length within 5% of lambda Wq.
- Histogram: every quantile of 200 000 exponential draws within 1% of the exact order statistic; across 30 orders of magnitude; at bucket edges (2^e, and the top of a bucket) within 0.4%. Bucket and window arithmetic checked with hand-computed values, including windows that are not whole buckets, a partial last bucket, events at exactly the end time, a width of 0.1 and 0.3.
- Mutations that now fail: coarser buckets, utilization without the slots divisor, p95 taken as p99, a rejected attempt counted in latency. These tests are not named V1.* checks yet; the oracle evidence ids for `modeled` entries come with the components (S-022 onwards).
- Perf (`node packages/engine/bench/bench.ts`, Node 22.23, not the pinned Node 24): recording one request (logical offer and finish, node arrive and finish, two gauge updates) costs about 260 ns, against about 540 ns per customer for the process-runtime M/M/4 (1.84 M customers/s): roughly +50% per request for a component that records everything. To be re-measured with the real component in S-022.

**Review** (model-reviewer, then fixes): pass with minor fixes. Fixed: `queue_age` removed from the probe (a step gauge reads lowest exactly when a queue is stuck; S-022 defines it), `finish` without `arrive`/`offer` throws, the record keeps events at the end time and averages the last bucket over the time it covers, rates divide by the span of the whole buckets, a non-integer bucket width no longer loops, rejected attempts are out of node latency (timeout semantics left to S-022), `node(id, slots)` refuses a different slot count and `amplification` creates no probe, `little()` is NaN unless drained, exports trimmed to what components use, perf claim restated with a committed bench, tests strengthened (Lq, M/M/4, p95, edges). Documented, not changed: a set-and-replace at one instant counts towards `max`; goodput <= throughput and amplification >= 1 hold only at the stated boundaries; the subnormal range is not bounded; the Node/Chromium agreement of `RunRecord` is by construction, not in a browser spec.

**Not done / for later**

- Units: seconds in, seconds out; the lab runtime converts to ms (S-050).
- The metric ids and aggregates in the contract (`latency_ms` with mean/max/p99 aggregates versus MP's `latency_p50/p95/p99`) are still to be settled in S-010b/S-024; the recorder offers all three percentiles.
- No snapshot sampling of the recorder for play yet (S-062 reads `RunRecord` after the run).
