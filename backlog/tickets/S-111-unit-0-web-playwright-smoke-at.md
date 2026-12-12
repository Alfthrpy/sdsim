---
id: S-111
title: "Unit 0 web: Playwright smoke at 360x800 and 1280x800"
milestone: S2
type: validation
owner: agent
review: agent
status: todo
priority: high
depends_on: [S-110]
estimate: 1
outputs:
  - apps/web/test/browser
---

## Context

S-110 built the Unit 0 site but its session could not download Chromium, so no page was opened in a
browser. Its tests render every page on the server and grade the lab on the real engine; layout, the
particle canvas and the lab Worker are unchecked in a browser.

## Tasks

1. Playwright spec that opens home, a lesson, a quiz and the lab at 360 x 800 and 1280 x 800.
2. Check: no console errors; the lab baseline run finishes and the replay clock moves; grading 12 cores shows a pass.
3. Screenshots of each page for the owner.

## Done criteria

- [ ] The spec passes at both sizes in Chromium
- [ ] Progress survives a reload and reset clears it
- [ ] Layout faults found in the screenshots are fixed or ticketed
- [ ] `python scripts/validate.py` passes

## Notes

(Filled in during the work.)
