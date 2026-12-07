---
id: S-020
title: "Engine run control and Worker protocol"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-007]
estimate: 1
outputs:
  - packages/engine/src/kernel
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-020. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

init/edit/run/snapshot/result protocol, event budget (kernel built in S-003). Also from the S-015 review: after a drained run report slots that were never released (`Pool.busy`/`waiting` above 0) and requests that were never answered, as a `failed` result, so a leaking component is not silent.

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Built** (`packages/engine/src/kernel/{protocol,session}.ts`, `docs/api.md`)

- `RunSession`: the state machine behind init -> edit -> run(play | skip | grade) -> result, with `cancel`. It owns no thread and no clock; the host calls `handle(message)` and `step()` (one slice of 50 000 events), so it can deliver `cancel` between slices and pace `play`. `runToEnd` is for tests, the CLI and lab CI.
- Event budget 5 M events per run (PLAN 9.4): a run that needs more ends with `result` status `budget_exceeded`, no result payload, so it cannot be graded. Exact at the boundary (a budget equal to the events needed is enough).
- Replay identity is (spec, seed, edit list): an edit or a second run rebuilds the model from time 0 and gives the same hash. A rejected edit changes nothing.
- Errors per PLAN 9.5: `handle` never throws; malformed messages are `error/state`, spec problems `error/spec` with a list, engine or component failures `error/failed`. Messages survive `structuredClone`.
- S-015 carry-over: when a run drains before its end time, `model.leaks()` is called and any finding becomes `error/failed`. There is no `failed` result in the protocol (PLAN 9.5 and the old Tasks text said "a failed result"; it is an `error` message). **S-022 and S-050 must implement `leaks()` for every Pool a model creates.** Requests never answered are already `SimInvariantError` from the process runtime.

**Evidence**: 24 session tests (hash identity across sessions, slice size, replay, budget edges, cancel, state errors, malformed messages, structuredClone), mutation-checked (budget cap removed; snapshots always on). Perf: `node packages/engine/bench/bench.ts` on Node 22.23: kernel only 6.3 M events/s, through `RunSession` 6.5 M events/s, so slicing costs nothing measurable (the loops differ in closure shape; only "no slower" can be read). No golden hash or oracle changed.

**Not done / for later**

- The Worker entry (`self.postMessage`, the 10 Hz timer, `hardwareConcurrency - 1` workers for grading) is S-060 and S-062; `browser/worker.ts` stays the spike bridge until then. The Worker transport is not tested in Chromium here.
- The 5 s grading budget on the phone is measured at S-071.

**Review**: code-reviewer, pass with minor fixes; all nine findings applied or documented (malformed messages, `init` during a run, constants and boundary tests, over-budget kernel, doc of `t`, `play` vs the replay, factory exception during edit, cancel when idle).
