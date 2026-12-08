---
id: S-108
title: "Metric ids and aggregates: align descriptors with what lab specs reference"
milestone: S2
type: contract
owner: agent
review: agent
status: todo
priority: medium
depends_on: [S-023a]
estimate: 1
outputs:
  - contract/CHANGELOG.md
---

## Context

Raised by the S-023a code review. Lab specs reference `metric: latency_ms` with `aggregate: p99` (and `error_rate`, `utilization`, `goodput_rps` and so on), while the descriptors list their own ids and aggregates: `service` and `api-server` expose `latency_ms` (aggregates mean, p99), the client exposes `latency_p50`, `latency_p95`, `latency_p99` each with aggregates mean and p99 (a p99 of a p99). MP 4.5 names the percentiles as separate metrics. Which node an un-noded metric in a target means is not written down either. S-010b generates the catalog and the C04 checks from the descriptors, so this has to be decided before that.

## Tasks

1. Decide the metric ids a lab target may name, and the aggregates each allows (mean, max, p99 over the window), against the lab specs in `sdlab/content` and MP 4.5.
2. Decide which node a target without `node` refers to (the client's logical view for `error_rate`, `goodput_rps`, `latency_*`).
3. Decide how a latency target is protected under shedding: the client latency includes requests refused at the door near 0 s (MP 4.5 wording, `docs/model/client.md`), so C12's pairing with `error_rate` or `goodput_rps` needs a tight ceiling, or the latency definition changes (a contract decision).
4. Align the three descriptors (`client`, `service`, `api-server`) and `docs/model/*.md`; record it in `contract/CHANGELOG.md`.

## Done criteria

- [ ] The decision is written down and the descriptors follow it
- [ ] Every metric id used by the sdlab lab specs resolves to exactly one descriptor metric
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
