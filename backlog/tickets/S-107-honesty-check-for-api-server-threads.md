---
id: S-107
title: "Honesty check for api-server threads blocked on a finite downstream pool, and for instance balancing"
milestone: S2
type: validation
owner: agent
review: agent
status: todo
priority: medium
depends_on: [S-022]
estimate: 1
outputs:
  - packages/components/test/blocking.test.ts
---

## Context

Split out of the S-022 reviews. `api-server` is labelled `modeled` for its queueing structure, but the case labs use most (threads held while a call is out to a **finite** db pool, `docs/lab-matrix.md` connection-pooling, timeouts, cascading-failure) has no closed form and is not covered by the V1 tests. The doc `docs/model/api-server.md` says so; a lab author reading only the badge would not know. Also, `instances x threads` is one shared line (a perfect balancer); a real balancer waits longer.

## Tasks

1. Exact check: a two-stage blocking system with exponential times (api threads hold a slot while calling a finite db pool with a bounded queue) solved as a continuous-time Markov chain on a truncated state space (a small numeric solver in the test), compared with the simulation: blocking probabilities, mean time in system.
2. Decide how instance balancing is labelled (an assumption id on `instances`, or a balancer parameter) and apply the decision to the descriptor.
3. If the check passes, widen the evidence list; if not, relabel the affected behavior `illustrative` with an assumption id.

## Done criteria

- [ ] The CTMC check exists as a test and agrees within tolerance (or the label is changed)
- [ ] The honesty decision for instance balancing is recorded in `docs/model/api-server.md`
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
