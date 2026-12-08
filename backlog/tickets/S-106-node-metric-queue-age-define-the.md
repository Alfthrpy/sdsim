---
id: S-106
title: "Node metric queue_age: define the sampling rule and record it"
milestone: S2
type: engine
owner: agent
review: agent
status: todo
priority: medium
depends_on: [S-022]
estimate: 1
outputs:
  - packages/engine/src/metrics/recorder.ts
  - packages/components/src/server.ts
---

## Context

Split out of S-022. MP 4.5 lists `queue_age` (the age of the oldest waiting request), and the message-queue, backpressure and connection-pool labs diagnose from it (`docs/lab-matrix.md`). The age of the oldest waiter grows linearly between events, so a gauge set only at events under-reports it, and `NodeProbe` has no such series yet. S-022 does not record it.

## Tasks

1. Decide the definition: the exact maximum over a bucket (piecewise linear: it peaks at a grant, an arrival or the bucket end), or the sample at the bucket end. Record the decision in `docs/api.md`.
2. Track the arrival times of the waiters in `serverBehavior` (a FIFO pool takes the head, a LIFO pool the tail) and feed `NodeProbe`.
3. Do not add a periodic event that keeps the kernel alive: a run must still drain by itself.
4. Oracle: M/M/1 at rho above 1 (the age grows with the run), and a bounded queue, against the exact value.

## Done criteria

- [ ] `queue_age` is recorded for `service` and `api-server`, with a test against a hand-computed trace
- [ ] The definition is in `docs/api.md` and in `docs/model/api-server.md`
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
