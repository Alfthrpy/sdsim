---
id: S-104
title: "Record OD-5 confirmation and sdlab Unit 0 follow-ups"
milestone: S0
type: decision
owner: agent
review: agent
status: done
priority: medium
depends_on: []
estimate: 1
outputs:
  - docs/PLAN.md
---

## Context

On 2026-12-04 the owner confirmed OD-5 (ADR 0003 #11) after seeing that `sdlab` finished Unit 0 with three lab specs: `single-machine-limits`, `connection-pooling` and `indexes-query-basics`, all `illustrative` and using db parameters (`cores`, `index_count`) that the catalog does not have. OD-5 allows one Unit 0 lab (threads and pool only, all `modeled`). The owner's rule: the simulator decides what it can simulate, so `sdlab` adjusts, and `sdsim` adds nothing for them. PLAN 10.4 already lists two of the follow-ups; the rest are not recorded.

## Tasks

1. In `docs/PLAN.md` OD-5 row: add that the owner confirmed it on 2026-12-04 and that `sdlab` adjusts.
2. In `docs/PLAN.md` section 10.4: add the missing follow-ups for `sdlab` (they are proposals; an `sdlab` session creates the tickets, never this repo):
   - `connection-pooling` becomes a secondary concept of `single-machine-limits`; its `lab.yaml` is removed;
   - `indexes-query-basics`: remove `lab` from `formats` and its `lab.yaml` (the 10.4 row of ADR 0003 #11 covers `formats` only);
   - `single-machine-limits/lab.yaml` is rewritten for threads and pool only, all `modeled`, no `illustrative`, no `cores`;
   - the lab is calibrated with the pinned CLI after the contract release.
3. Say in the ticket Notes that `sdlab` was not edited.

## Done criteria

- [x] OD-5 row and 10.4 updated
- [x] No file of `sdlab` changed
- [x] `python scripts/validate.py` passes

## Notes

- `docs/PLAN.md`: OD-5 row confirms the decision (2026-12-04); section 10.4 has one new row (the rewrite of the three Unit 0 specs into one) and two rows reworded; section 13 item 5 points to it.
- Checked read-only against `sdlab` (clean checkout, nothing edited): `secondary_concepts` is a field of `lab.yaml`, not of `concepts.yaml`; `scripts/validate.py` counts a secondary concept as having its lab, so `connection-pooling` keeps `lab` in `formats`.
- **Coupling found by review:** in `sdlab`, removing `lab` from `formats` while the `lab.yaml` exists is only a warning, and deleting the `lab.yaml` while `lab` stays in `formats` is an error once the concept is at `review`. The two edits for `indexes-query-basics` must be one change; the 10.4 row now says so.
- The new 10.4 row is the `sdlab:<Unit 0 lab spec ticket>` that S-080 waits for; there is no second ticket for it.
- Not verified: that `threads` and `pool` will be `modeled` with evidence (no catalog yet, S-010b), and whether the objectives of `single-machine-limits` can be practised with threads and pool only; that is S-080's check and the sdlab authors' call.
- Review: `code-reviewer`, pass with minor fixes, all applied.
