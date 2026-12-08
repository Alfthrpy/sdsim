---
id: S-025a
title: "DB basic"
milestone: S2
type: engine
owner: agent
review: agent
status: in-progress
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

- [ ] The PLAN row's outputs exist and behave as described above
- [ ] Definition of done in `docs/PLAN.md` section 9.7 is met
- [ ] `python scripts/validate.py` passes

## Notes

**Component** (`packages/components/src/db`, `docs/model/db.md`): the `db` type with `pool`, `read_ms`, `write_ms`; one first-come line, exponential service, the write commit point at the end of service (counter `<id>/commits`), the db never rejects. It is the shared `serverBehavior` with two additions: a separate mean for writes (`writeServiceMs`, its own seeded stream) and an `onServed` hook that runs at the commit instant, before the slot is released and the reply sent.

**Decisions**

- No `cores` parameter (MP leaves CPU out). The `connection-pooling` lab in sdlab uses it provisionally and will fail C13 until S-025b or until sdlab drops it. For sdlab to know: the `db` node of the caching lab (`pool`, `read_ms`, `write_ms`) validates as it stands.
- `pool` range 1 to 1024 (the lab edits it between 1 and 100), default 10.
- The waiting room is 100,000 and not a parameter; the db answers only `ok`.
- The commit counter is not a descriptor metric: MP 4.5 has no metric for it. S-023b's `duplicate_effects` will read it.

**Evidence** (`packages/components/test/db.test.ts`): M/M/4 Erlang C through the db, M/G/1 Pollaczek-Khinchine for a read/write mix, utilization, the commit point under a client timeout.

