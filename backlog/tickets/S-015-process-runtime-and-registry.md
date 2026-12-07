---
id: S-015
title: "Process runtime and registry"
milestone: S2
type: engine
owner: agent
review: agent
status: done
priority: high
depends_on: [S-007, S-010]
estimate: 1
outputs:
  - packages/engine/src/process
  - packages/engine/src/registry
  - docs/api.md
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-015. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

Generator processes, reply/call/handoff, hold/release on Station and Pool, component registry and descriptor loading; docs/api.md lists every export (ADR 0003 #1, #2, #4, #6).

## Done criteria

- [x] The PLAN row's outputs exist and behave as described above
- [x] Definition of done in `docs/PLAN.md` section 9.7 is met
- [x] `python scripts/validate.py` passes

## Notes

**Built**

- `packages/engine/src/process/`: `commands.ts` (`hold`, `call`, `reply`, `handoff`, `Outcome`, `Request`, `Node`), `pool.ts` (`Pool`, the old `Resource` renamed; `acquire()` command, FIFO, slot may stay held across a `call`), `station.ts` (`Station.serve`), `runtime.ts` (`spawn`, the drive loop, `LogType`; every arrival and answer is an event-log record).
- `packages/engine/src/registry/`: `Registry` (`register(module, trust)`), `Network` (`add`, `connect`), `checkDescriptor` (D01-D09), `resolveParams` (C04, C13), `RegistryError`/`Problem`.
- `docs/api.md` lists every export with its gate; `test/api-doc.test.ts` fails if the entry point and the file disagree (mutation-checked). `contract/RULES.md` records the engine-local rule ids D01-D09.
- Spike helpers (`runMMc*`) stay exported and are marked "not part of 1.0.0" in api.md.

**Evidence**

- Oracles through Registry + Network (`network-oracles.test.ts`, seeds 1-10, 60000 customers, warm-up 6000): tandem M/M/inf -> M/M/1 mean 2.499 vs 2.5; one thread held across the call, M/G/1 with S = Exp(2)+Exp(2), mean 1.752 vs 1.75; four threads held, M/M/4 Erlang C; `Station` M/M/4; M/M/1 p99 = ln(100)/(mu - lambda) within 10% (separates FIFO from LIFO, which the means cannot). Pooled mean within 2% (about 6 standard errors), each seed within 5% (10% at rho 0.8, where one seed was seen 6% off).
- Mutation checks: releasing the thread before the call gives about 1.17 (test fails); `Pool` as LIFO is caught by the p99 test (model-reviewer's probe); removing an api.md row fails the doc test.
- Golden hash of a fixed process scenario pinned (`8fa67511`); no existing hash or oracle changed, so no CHANGELOG line. Not run: `test:browser` (CI runs it).
- Perf (`node packages/engine/bench/bench.ts`, Node 22.23, M/M/4 rho 0.8): processes 4.3-4.7 M events/s before and after (noise: callbacks varied 5.1-5.8). The A4 5 M/s miss is unchanged; this ticket did not try to fix it.

**Review** (both independent subagents; findings applied)

- model-reviewer: semantics correct, formulas right. Applied: FIFO test with a same-instant arrival, p99 tail oracle, tighter tolerance with rationale and per-seed means, M/M/c with held slots, tie rule documented and pinned, Pool docs (release before reply, leak), honesty checks D07/D08, test fixtures no longer claim `modeled`.
- code-reviewer: no runtime defect. Applied: descriptor checks no longer crash on malformed input (D09), schema kebab pattern, unknown parameter is C13, D01-D09 recorded in RULES.md, stricter api-doc test, `Pool.grant` no longer public, `rng(purpose)` returns one stream per purpose, params and node-id guards, descriptor fixtures of the contract run through `checkDescriptor`, log-type mapping and compaction path tested.

**Not done / follow-ups**

- A finite db pool with threads that block on it has no closed form: it needs the Ciw cross-check (V3) before a component built on it is labelled `modeled`. G2 is not claimed as proven by this ticket.
- Pool cancel and bounded queue: S-105. Leak detection at the end of a drained run belongs to run control (S-020).
- `kernel/mmc-process.ts` still lives in `kernel/` and imports `process/`; it is a spike helper that leaves before 1.0.0.
- Registry `trust` is self-asserted; only the curated-list builder may pass `curated` (documented).
