---
id: S-009
title: "Owner setup: LICENSE and GitHub Pages"
milestone: S0
type: infra
owner: human
review: none
status: blocked
priority: high
depends_on: []
estimate: 1
outputs:
  - LICENSE
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.1, ticket S-009. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

The remote Alfthrpy/sdsim exists (created at the owner's go-ahead, S-014). Remaining: add the MIT LICENSE (OD-1) and enable GitHub Pages (OD-2).

## Done criteria

- [ ] The PLAN row's outputs exist and behave as described above (`LICENSE` is done; GitHub Pages is not, see Notes)
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met for the LICENSE part
- [x] `python scripts/validate.py` passes

## Notes

- The owner handed this ticket to the agent on 2026-12-07 (it is `owner: human`; the delegation is the owner's, in chat).
- **Done:** `LICENSE` (MIT, "SD Lab contributors", the same wording as the MIT part of `sdlab/LICENSE`); README license section updated. No code or content file was changed.
- **Not done: enabling GitHub Pages (OD-2).** `gh api repos/Alfthrpy/sdsim/pages` is refused by the agent environment's proxy (HTTP 403, path not permitted), so an agent cannot read or change the Pages setting. The owner enables it in the repository: Settings, Pages, Source = GitHub Actions (about 30 seconds). Until then S-060 stays blocked on this ticket. When it is done, set this ticket to `done`.
- Review: `review: none`; the license text is the standard MIT text.
