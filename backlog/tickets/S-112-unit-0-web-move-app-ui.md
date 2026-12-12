---
id: S-112
title: "Unit 0 web: move app UI strings into contract ui.web keys"
milestone: S2
type: contract
owner: agent
review: agent
status: todo
priority: medium
depends_on: [S-110]
estimate: 1
outputs:
  - contract/i18n/id.yaml
  - apps/web/src/strings.ts
---

## Context

S-110 keeps the web app's own UI text in `apps/web/src/strings.ts` (precedent: spike-c), because the
contract had no keys for it. Learner-facing text belongs in the contract i18n.

## Tasks

1. Add `ui.web.*` keys to `contract/i18n/id.yaml` for the strings in `apps/web/src/strings.ts`, through the
   contract change protocol in `docs/PLAN.md`.
2. Read them through the bundled i18n in the app; delete `strings.ts`.

## Done criteria

- [ ] No learner-facing text is hard-coded in `apps/web/src`
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
