---
id: S-109
title: "V4(d) metastable look-aside cache reproduction (HotOS '21 section 2.2)"
milestone: S2
type: validation
owner: agent
review: agent
status: todo
priority: high
depends_on: [S-024, S-030a]
estimate: 1
outputs: []
---

## Context

BG1 needs V4(d) green (`docs/PLAN.md` section 8, S2 row). PLAN section 8 lists the V4 reproductions as HotOS '25, Brooker 2022, backoff/jitter and HotOS '21 section 2.2; V4(d) is the last one (registry id `metastable-failures-hotos21` in sdlab). The S-024 model review read section 2.2 "Look-aside Cache": when the cache is lost while the system is in the vulnerable state, the db overloads, and the cache stays empty because the application's timeout marks the slow queries failed so nothing is stored; the low hit ratio keeps the db slow, which keeps the cache empty (a sustaining effect). S-024 could not reproduce this: it has only the analytic check `V1.cache.cold-start`, which is not V4(d).

## Tasks

- Reproduce the shape: a healthy look-aside system at a high hit ratio, a `cache-flush` (S-030a) while the db is sized for the miss traffic of only a small share, and show the failure persisting after the trigger is gone, then recovering only when load drops.
- Decide with S-023b (a PLAN ticket with no backlog file yet; add it to `depends_on` when it exists, as well as S-030a) whether an edge timeout skips the fill (today the api-server fills on every later `ok`, even a late one, so a backlog refills the cache and the system recovers; see `docs/model/cache.md` Limits). The reproduction needs the paper's behavior: a timed-out read stores nothing.
- Read the paper section again from the source, record the numbers or shape used, and name the check `V4.cache.*` in the cache descriptor evidence when it passes.

## Done criteria

- [ ] The check exists, passes in at least 8 of 10 seeds, and is named in the cache descriptor evidence (or the cache is relabeled for the sustaining behavior)
- [ ] `docs/model/cache.md` Limits updated; `docs/lab-matrix.md` row updated
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
