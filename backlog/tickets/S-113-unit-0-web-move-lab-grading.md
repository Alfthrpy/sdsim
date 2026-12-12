---
id: S-113
title: "Unit 0 web: move lab grading into packages/lab-runtime"
milestone: S2
type: engine
owner: agent
review: agent
status: todo
priority: medium
depends_on: [S-110]
estimate: 1
outputs:
  - packages/lab-runtime
  - apps/web/src/lab
---

## Context

S-110 grades the Unit 0 lab inside the web app (`apps/web/src/lab/sim.ts` and `grade.ts`) because
`packages/lab-runtime` is still empty. The conventions put grading in the lab runtime, and the UI must not
import the engine; today only the Worker does, and no lint rule enforces it.

## Tasks

1. Move `engineParams`, `measure`, `grade` and the structural-rule checks into `packages/lab-runtime`, with
   their tests.
2. The web Worker calls the lab runtime; the page keeps importing only engine-free code.
3. ESLint boundary: files in `apps/web/src` other than the Worker cannot import `@sdsim/engine` or
   `@sdsim/components`.

## Done criteria

- [ ] The lab's reference and wrong answers grade the same as before on 5 seeds
- [ ] Lint fails if a page imports the engine
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
