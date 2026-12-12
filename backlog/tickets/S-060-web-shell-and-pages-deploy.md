---
id: S-060
title: "Web shell and Pages deploy"
milestone: S2
type: ui
owner: agent
review: agent
status: in-progress
priority: high
depends_on: [S-007, S-013, S-009]
estimate: 2
outputs:
  - apps/web
  - .github/workflows/pages.yml
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-060. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Vite app, Worker bridge (from spike A), hash routes, mobile layout, Pages deploy, Playwright smoke at 360 x 800.

## Done criteria

- [ ] The PLAN row's outputs exist and behave as described above (`apps/web` and `pages.yml` exist; the Pages deploy and the Playwright smoke at 360 x 800 are not done, see Notes)
- [ ] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

- The owner asked (2026-12-12) for an MVP they can see in a browser. This session built the shell and, as its first route, the `caching-basics` tune lab running on the real engine, so there is something to look at before S-061, S-062, S-068 and S-063a. Those tickets stay open: what is here is a first cut of each, to be replaced or hardened by them.
- **What exists:** `apps/web` (Vite, React, uPlot). Hash routes: `#` lists labs, `#caching-basics` is the lab. The lab follows `docs/design/lab-flow.md`: case, play the baseline (seed 1, replayed with play, pause, speed and a scrubber), tune in a bottom sheet (the lab's `allowed_edits`), play your design against the baseline, check over seeds 1 to 5 (targets, structural rules, tiered hints, debrief after a pass or three failed checks). Node states follow lab-flow section 2 with its illustrative thresholds; the honesty badges come from the descriptors.
- **Worker bridge:** `src/sim/worker.ts` drives one engine `RunSession` per seed in skip mode, slice by slice, and drops a run that a newer request supersedes. `src/sim/model.ts` is the model factory: a stand-in for the lab runtime (S-050), which should take over `factory` and `evaluate`.
- **Strings:** all chrome from `contract/i18n/id.yaml`; lab text from the lab spec. The lab is the contract's conformance copy `contract/fixtures/valid/caching-basics.yaml` until S-100 bundles a pinned sdlab commit.
- **Check rule (placeholder):** a design passes when every target holds on all five seeds and every structural rule holds. S-050 decides the real rule.
- **Tests:** `apps/web/test/model.test.ts` (baseline fails at about 84% database utilization, the reference solution passes, wrong answer 1 fails, same seed gives the same log hash, edits are clamped to `allowed_edits`) and a server-side render smoke test. The root Vitest config now includes `apps/*/test`.
- **Not done:** the Pages deploy needs S-009 (the owner sets Settings, Pages, Source = GitHub Actions); `pages.yml` runs on pushes to `main` and by hand. The Playwright smoke at 360 x 800 was not written: this environment has no browser to run it in.
