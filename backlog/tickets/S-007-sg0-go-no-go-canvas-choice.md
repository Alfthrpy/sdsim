---
id: S-007
title: "SG0: go/no-go, canvas choice, build vs adopt"
milestone: S0
type: decision
owner: human
review: none
status: done
priority: high
depends_on: [S-003, S-003b, S-005, S-006]
estimate: 1
outputs:
  - docs/decisions/
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.1, ticket S-007. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Owner decision from a one-page agent summary: go/no-go (A1-A3 pass, A5 or fallback), OD-7 build vs adopt, OD-8 canvas. Recorded as an ADR.

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

- The owner handed this `owner: human` ticket to the agent on 2026-12-07 and asked it to decide from its recommendation; the decision is recorded in `docs/decisions/0005-sg0-go-build-svg.md` (GO, build, SVG, the 15-lab list).
- **S-008 was waived as a dependency.** The owner did not run the phone trial before SG0, so `depends_on` no longer lists S-008. S-008 stays `todo`; the phone is measured at BG1 (S-071) and on the deployed site. The ADR says what happens if grading is too slow on the phone.
- A4 (5 M events/s) is missed by the M/M/c models; GO does not need it (MP 9). A5 on the phone and the 4x throttle case are not measured.
- OD-4 is decided here, so S-011 (`review: human`, waiting on OD-4) is set to `done`.
- Next ready agent tickets: S-015 and S-020.
