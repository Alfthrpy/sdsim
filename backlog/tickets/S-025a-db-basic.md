---
id: S-025a
title: "DB basic"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-022]
estimate: 1
outputs:
  - packages/components/src/db
  - docs/model/db.md
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-025a. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Pool as slots, read_ms/write_ms, write commit point (MP 4.2).

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Component** (`packages/components/src/db`, `docs/model/db.md`): the `db` type with `pool`, `read_ms`, `write_ms`; one first-come line, exponential service, the write commit point at the end of service (counter `<id>/commits`), the db never rejects. It is the shared `serverBehavior` with two additions: a separate mean for writes (`writeServiceMs`, its own seeded stream) and an `onServed` hook that runs at the commit instant, before the slot is released and the reply sent.

**Decisions**

- No `cores` and no `index_count` (MP leaves CPU out; OD-5 and S-104: sdlab adjusts, sdsim adds neither). Three sdlab labs write them (`single-machine-limits`, `connection-pooling`, `indexes-query-basics`) and fail C13 here until sdlab reduces them to one lab. The `db` node of the caching lab (`pool`, `read_ms`, `write_ms`) validates as it stands.
- `pool` range 1 to 1024 (the lab edits it between 1 and 100), default 10.
- The waiting room is 100,000, an engine safety limit and not a parameter; the db answers `ok` and rejects only past it.
- A write is recognised by `request.write` on the request passed to `call`; the cache (S-024) must copy it when it builds its own request.
- The commit counter is not a descriptor metric: MP 4.5 has no metric for it. S-023b's `duplicate_effects` will read it.

**Evidence** (`packages/components/test/db.test.ts`): M/M/4 Erlang C through the db, M/G/1 Pollaczek-Khinchine for a read/write mix, utilization, the commit point under a client timeout.


**Reviews** (independent subagents): code-reviewer: pass with minor fixes, all applied (docs corrected on the waiting room and on `cores` against OD-5; the commit-point test now counts writes exactly with a 100 ms timeout and drained run; a new test proves the commit runs while the connection is held and before the caller resumes; "more connections" checked over five seeds with softened wording). model-reviewer: pass with minor fixes, all applied: the waiting-room statement corrected and tested (a refused write does not commit); the commit-point evidence renamed `V10.db.commit-point` (a behavior check, not an oracle) and the monotonicity test moved out of the V1 block; P-K run lengthened to about 3 standard errors; utilization oracle at 4 connections for the caching lab's numbers; a test that `write_ms` does not change read draws; a pinned golden hash; `onServed` refused together with `downstream` (leaf only); doc notes on the fixed service-time shape (p99 about 4.6 times the mean), overload that does not heal, and the registry sources for the pool-size claim; G10 recorded as not built. Not done: an oracle for the mean wait of a mixed load at several connections (no closed form; a Ciw cross-check would add one).
