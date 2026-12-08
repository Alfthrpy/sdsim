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

**Evidence**: an M/M/1 run through the real runtime and the probes, 10 seeds x 40 000 customers: Little's law within 2% at the node and for the client on every seed, pooled mean latency within 2% of 1/(mu - lambda), utilization within 2% of rho, p99 within 10% of ln(100)/(mu - lambda). Histogram error bound checked on 200 000 exponential draws and over 30 orders of magnitude; bucket arithmetic (counter and gauge across bucket edges) checked by hand-computed values. Mutation: coarser buckets fail five tests. Perf: recording one request (arrive + finish) costs about 180 ns on Node 22, against 5 M events/s for the kernel (about 200 ns per event), so a component that records every request roughly doubles its per-request time; measured only in isolation, to be re-measured in S-022 with the real component.

**Not done / for later**

- Units: seconds in, seconds out; the lab runtime converts to ms (S-050).
- The metric ids and aggregates in the contract (`latency_ms` with mean/max/p99 aggregates versus MP's `latency_p50/p95/p99`) are still to be settled in S-010b/S-024; the recorder offers all three percentiles.
- No snapshot sampling of the recorder for play yet (S-062 reads `RunRecord` after the run).
