---
id: S-110
title: "Unit 0 web app: home, lessons, quiz, lab (design A)"
milestone: S2
type: ui
owner: agent
review: agent
status: review
priority: high
depends_on: []
estimate: 4
outputs:
  - apps/web
  - apps/web/scripts/bundle.ts
  - apps/web/content.lock
---

## Context

Owner directive (2026-12-12): ship the Unit 0 website as a finished product, not a prototype, in the visual
direction the owner picked on the design canvas ("A, Ruang kendali": dark control room). No accounts; progress
in localStorage. Mobile and desktop. Animated with a mature library. Hosting moves from GitHub Pages (S-009) to
Cloudflare Pages; connecting the repository there is the owner's step. Stack is free to choose.

The owner's rule for system diagrams: topology must be factual (one edge per real connection in the lab spec),
and traffic on an edge must follow the real request rate on that edge.

This ticket takes the parts of S-060, S-061, S-062, S-063a, S-068, S-100, S-101 and S-102 that Unit 0 needs.
Those tickets stay open for the general (multi-lab) versions.

## Tasks

1. `apps/web`: Vite, React, TypeScript, Motion for animation, hash routes, design tokens from the canvas.
2. `apps/web/scripts/bundle.ts`: read a pinned sdlab commit (Unit 0 lessons, questions, lab spec) into JSON;
   `content.lock` records the commit.
3. Home with the Unit 0 map (8 concepts, prerequisite edges), lesson reader with illustrations, quiz player
   (mcq, multi, order, match, estimate) with explanations, progress page with reset.
4. Lab `single-machine-limits`: runs the real engine (`@sdsim/engine`, `@sdsim/components`) in a Worker, seed 1
   for replay and seeds 1-5 for grading (K = 5, docs/design/lab-flow.md); topology view users -> 3 app instances -> db with edges and particles
   from the recorded edge rates; play, pause, speed and scrubber; charts with target lines; result view with
   per-target value, structural rule, hints by tier, debrief.
5. Honesty: the lab is marked illustrative as the spec says; `db.cores` maps to the db's slots (each query holds
   one core for its service time, pool not limiting), stated on screen; the even split across app instances is
   the engine's assumption and is stated on screen.
6. Playwright smoke at 360 x 800 and 1280 x 800: moved to S-111 (Chromium could not be downloaded here).

## Done criteria

- [x] `npm run build -w @sdsim/web` produces a static site in `apps/web/dist`
- [x] All 8 Unit 0 concepts open with their lesson and quiz (server render test)
- [ ] Progress survives a reload; reset works (checked in a browser in S-111)
- [x] The lab grades with the engine and passes with the reference solution (12 cores) and fails with each
      wrong answer in the spec
- [x] Lint, format, typecheck and tests pass
- [ ] Playwright smoke passes at both sizes (S-111)
- [x] `python scripts/validate.py` passes

## Notes

- Stack: Vite 8, React 19, Motion 15 for page, list and layout animation; the lab's traffic dots are a canvas
  layer at a fixed 80 px/s on screen, so sim speed changes how many dots move, never how fast.
- Content: `bundle.ts` reads sdlab f27dbff (8 concepts, 74 questions, 3 lab specs). Only
  `single-machine-limits` is playable; `indexes-query-basics` and `connection-pooling` need parameters that
  OD-5 has not settled, so the app shows no lab for them.
- Lab: the engine runs in a module Worker; the Lab page is a lazy chunk, so the engine stays out of the first
  load. Seed 1 is replayed; seeds 1-5 are graded. Real-engine results: 4 and 6 cores fail with errors, 8 fails
  db utilization, 10-16 pass, 64 meets the targets and breaks the budget rule. `db.cores` maps to the db's
  slots (the db component has no cores parameter, OD-5); the screen says so.
- Tests: `apps/web/test` grades the reference and every wrong answer on 5 seeds, checks the quiz answer keys
  and number parsing, and renders every page and section on the server.
- Not checked in a browser at first: Chromium could not be downloaded in this environment (S-111).
- Later checked by hand in a browser on the Cloudflare Pages preview, at 1440 and 500 px wide, over four
  passes. Fixed: entrance animations moved to CSS keyframes (JS-driven ones left content invisible);
  stale pages under fast navigation; database node text overlap and clipped app node lines in the lab
  scene; header rate at the last second; Menu button on desktop; order-quiz items stacking on one spot (a
  class clash with the glossary popover); match quiz right column in the same order as the left (now
  always shuffled away from it) with the right pair shown on a wrong one; verdict as a list, failing items
  first; a caption when the replay shows the start and not the chosen size; scrollbar layout shift;
  progress rows; centred footer; Enter focus after an estimate; half-filled marks for begun steps; a
  loading line while the lab chunk loads; begun state on step pills; a link back to unfinished reading
  on the score screen; match rows aligned across columns with room kept for the pair number. Automated
  browser tests remain S-111.
- App UI text lives in `apps/web/src/strings.ts` until S-112.
- Review (code-reviewer, independent): pass with fixes. Applied: one engine-free grading module
  (`lab/grade.ts`) used by both the Worker and the page, so the tested pass rule is the one the learner sees;
  `measure` handles each aggregate the schema allows or throws; concept short names and step counts moved
  to `strings.ts`; the dots legend, write-dot share and instance count are read from the lab spec; the promo
  is the step where the rate rises; the particle loop draws only when something changed; guards in
  `recent` and `load`; drawer focus trap and focus return; disabled scrubber ignores keys; quiz score count
  respects reduced motion; "next session" goes to one with unanswered questions; re-checking the same size
  is not a new attempt. Moved to S-113: grading into `packages/lab-runtime` with a lint boundary.
  Left as is: `bundle.ts` re-pins the lock to the sdlab commit it reads (running it is the update step);
  radio groups use native Tab and Space, not arrow keys.
- Hosting: Cloudflare Pages, build `npm ci && npm run build -w @sdsim/web`, output `apps/web/dist`,
  `NODE_VERSION=24`. Connecting the repository is the owner's step.
