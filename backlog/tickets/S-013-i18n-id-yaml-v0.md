---
id: S-013
title: "i18n id.yaml v0"
milestone: S1
type: contract
owner: agent
review: agent
status: done
priority: medium
depends_on: [S-010]
estimate: 1
outputs:
  - contract/i18n/id.yaml
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.2, ticket S-013. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

UI chrome, component/metric labels, mechanism templates for the slice; reviewed by sdlab's content-reviewer.

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

- **Output:** `contract/i18n/id.yaml`, one flat map of 190-odd keys; key shape = a descriptor `label_key` (`descriptor.schema.json` label pattern). Groups: `ui.*`, `state.*`, `honesty.*`, `component.*` (all 12 of MP 4.3), `param.*` and `traffic.*` (the parameters of the four sdlab lab specs), `policy.*`, `scenario.*`, `metric.*` (MP 4.5 plus `latency_ms` and `node_status`), `aggregate.*`, `unit.*`, `mechanism.*`.
- **Tests:** `contract/test/i18n.test.ts` (format, duplicates, placeholders, coverage); `contract/scripts/check_i18n_against_sdlab.py ../sdlab` reports 0 missing keys for `caching-basics`, `connection-pooling`, `indexes-query-basics` and `single-machine-limits` (not run in CI: no sdlab checkout; S-053).
- **Review:** `content-reviewer` (Indonesian text; pass with fixes, all high and medium findings applied) and `code-reviewer` (pass with minor fixes, applied; a mutation run showed a quoted duplicate key was missed, now caught).
- **Open points for later tickets:**
  - S-010b / S-024: the metric ids in `id.yaml` follow the master plan (`cache_hit_ratio`, `latency_p50/p95/p99`), while sdlab specs use `latency_ms` with an aggregate, and `descriptors.yaml` (illustrative) uses `hit_ratio`. Settle one name; add a test that every `label_key` of the catalog resolves (rule L01 in `RULES.md`).
  - S-068: which `mechanism.*` template is chosen and what `{node}` and `{other}` bind to is the grader's job; `error_rate` is assumed to count shed and timed-out requests (MP 4.5).
  - The debrief opening rule differs between `docs/design/lab-flow.md` (after the hint tiers are exhausted) and the master plan A4 and sdlab (after a pass or 3 failed attempts). `ui.debrief.locked` follows A4; reconcile in S-068.
  - Words changed after review, on purpose: `Periksa` (step and button; the master plan said `Nilai`), node states `Lancar / Sibuk / Kewalahan` (lab-flow proposed `ok / Gagal`), `Cache-aside` for the look-aside mode (the lesson's term), `Dependency`, `Replica lag`. The owner may overrule any of them; a key keeps its id, so only the string changes.
  - `ui.error.budget-exceeded` assumes PLAN 9.4 `budget_exceeded` is a result the UI shows.
