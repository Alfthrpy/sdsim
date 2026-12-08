# Public API

Everything exported from a package's entry point is public and listed here, with the gate (ADR 0003 #5, #6) that uses it. A name that is not in this file must not be exported; `packages/engine/test/api-doc.test.ts` fails if `src/index.ts` and this file disagree. Until 1.0.0 (PLAN 9.6) a change here is a minor at most; after the freeze, a removed or changed entry is a major.

Gates: **G1** caching lab (client, app, cache, db), **G2** Unit 0 lab (app threads, db pool), **G3** async queue and worker, **G4** a rate limiter written in `sandbox/`.

## `@sdsim/engine`

### Kernel and randomness

| Export | What | Used by |
| --- | --- | --- |
| `Kernel` | Event loop: simulated clock, `schedule(delay, fn)`, `run({ untilTime, maxEvents })`, `log(type, node, request)`, `logHash` (streaming hash of the event log) | all gates; the determinism test |
| `RunStatus` | Why `run` returned: `drained`, `time` or `budget` | all gates |
| `stream(seed, componentId, purpose)` | The seeded stream of one component and purpose; streams are independent | all gates |
| `RandomStream` | `uniform()` and `exponential(rate)`; every draw goes through the deterministic logarithm | all gates |
| `EventHeap` | The `(time, seq)` min-heap behind the kernel | tests only; make it internal before 1.0.0 |
| `SimInvariantError` | An engine invariant broke: a bug in a component or the engine, never a user mistake | all gates |

### Processes: how a node handles a request (ADR 0003 #2, #4)

A node's behavior is a generator `(request) => Process`. `yield` hands a command to the runtime; the value of `yield call(...)` is the callee's `Outcome`, for every other command it is `"ok"`.

Rules a component author needs:

- **Order at the same time.** Events at the same simulated time run in the order they were scheduled. A request reaches its callee at once, inside the caller's step; the callee's answer comes back as a separate event, scheduled after anything the callee scheduled before replying. A slot handed from `release()` to a waiter is such an event too, so an arrival at the instant of a release queues behind the waiters. Do not build behavior on exact ties (a rejection or a timeout at the same instant as a departure) without pinning it in a test.
- **Release before reply.** `reply` ends the generator, so nothing after it runs. A slot that is not released is leaked silently: the next acquirers wait forever, and a drained run ends with `busy` above 0. The pool does not know who owns a slot. Check `busy === 0` and `waiting === 0` after a drained run.
- **Every request is answered once.** A node that ends without `reply` or `handoff`, answers twice, or yields after its reply throws `SimInvariantError`. A cycle of nodes calling each other without a `hold` overflows the stack.
- **Streams.** `env.rng(purpose)` returns the same stream object for the same purpose; draws continue its sequence.

| Export | What | Used by |
| --- | --- | --- |
| `Behavior`, `Process`, `Command` | Types of a behavior, the generator it returns and what it may yield | all gates |
| `Request` | `{ id, key, write?, fill? }`: a request id, the key index (0 is the most popular) drawn from the traffic's seeded Zipf stream, whether it is a write (default read), and whether it is a fill-back (the api-server offers a value to a node that answered `miss` to the same request, so any component that answers `miss` must handle it; it keeps the request id, so the log shows a second arrival and answer for that id at that node) | G1 (cache key); all gates carry it |
| `Outcome` | `"ok"`, `"error"`, `"rejected"` (refused the work) or `"miss"` (does not have the answer, so the caller may ask the next edge; not a failure): how a node answered | all gates |
| `Node` | `{ id, index, type, downstream, behavior }`; `downstream` is the next nodes in edge order | all gates |
| `hold(delay)` | Wait for simulated time | all gates |
| `call(node, request)` | Forward downstream and wait for the answer; held pool slots stay held | G1, G2 |
| `callMany(nodes, request, need)` | Call every node at once and wait until `need` answered `ok` or all answered (value `ok`, else the last failure); calls still running are not cancelled. Fan-out for sharding and quorum | G2 (fan-out), G3 |
| `reply(outcome)` | Answer the sender and end this node's work on the request (release held pools first) | all gates |
| `handoff(outcome)` | Answer the sender now and keep running; the sender does not wait for the rest | G3 (accept work, continue it), G1 (answer, then fill the cache) |
| `spawn(kernel, process)` | Start a process with no sender: a client, a traffic source, a test | all gates |
| `LogType` | The record types the runtime writes to the event log: `arrive`, `reply*`, `handoff*` (each for `Ok`, `Error`, `Rejected` and `Miss`; the two `Miss` types are appended as 8 and 9, so existing hashes do not change) | the golden hashes (not a gate) |
| `Pool`, `PoolOrder` | `capacity` slots, waiters served FIFO (default) or LIFO (`PoolOrder`), `acquire()` command, `release()`, `busy`, `waiting`; a slot may stay held across a `call`. A waiter cannot be withdrawn and the queue is not bounded (S-105) | G2 (threads, connection pool), G1, G3 |
| `Gate` | A wait point: `yield gate.wait()` parks the process, `gate.open()` resumes every parked process in order, each as its own event at the current time; reusable; `waiting`. Single flight (cache coalescing): the opener leaves the answer in a variable the waiters read | G1 (cache coalescing), G3 |
| `Station` | A `Pool` plus one sampled service time: `yield* station.serve()`; checked against M/M/4 | G1 (db), G3 (worker pool) |
| `Traffic`, `ResolvedTraffic` | The lab spec's `traffic` block (`schedule` of `{at_s, rate}` steps, `read_share`, `keys`, `skew`) and the same with defaults filled in (all reads, 1000 keys, uniform); out-of-range values are `RegistryError` C04 | G1 (client, cache), G2 |
| `zipfSampler(keys, skew, rng)` | Key index in `[0, keys)` with probability proportional to `(i + 1)^-skew`; skew 0 is uniform; table built once per call (about 0.2 s for the limit of 1,000,000 keys; at skew 3 and that many keys the weights past the first 200,000 or so are lost in rounding, about 1e-7 of the mass), arithmetic that is bit-identical in Node and Chromium | G1 (client), G2 (sharding by key) |
| `meanCvSampler(mean, cv, rng)` | A service time with a given mean and coefficient of variation from exponential draws (cv 1 exponential, below 1 Erlang mixture, above 1 hyperexponential); matches two moments only, not a gamma tail | G1, G2 (api-server) |
| `serviceSampler(kind, mu, rng)`, `ServiceKind` | Service-time distributions with mean `1 / mu` (exponential, deterministic, Erlang-4, hyperexponential) | G1, G2, G3 |

### Run control and the Worker protocol (PLAN 3.1, 9.4, 9.5)

`RunSession` is the state machine behind `init(spec, seed)` -> `edit(changes)` -> `run(mode)` -> `result`. It owns no thread and no clock: the host (the Worker entry, a test, the CLI) delivers messages with `handle` and drives a started run with `step`, one slice of events at a time, so it can deliver `cancel` between slices and pace `play` itself. The model of a run (built from the spec, the seed and every edit by the lab runtime) is behind `ModelFactory`; the engine treats spec and edits as opaque. Replay identity is (spec, seed, edit list): an edit rebuilds the model from time 0, and running again gives the same event-log hash. Every message is answered with `ready`, `result`, `cancelled` or `error` and `handle` never throws: a malformed or misplaced message is `error` with kind `state`, a spec problem is a list (kind `spec`), an engine or component failure, including work left stuck after a drained run, is kind `failed` (there is no `failed` result). `init` during a run answers the abandoned run with `cancelled`; `edit` during a run is a state error. Messages are plain data and survive `structuredClone`.

| Export | What | Used by |
| --- | --- | --- |
| `RunSession` | `handle(message)`, `step()`, `runToEnd(mode)`, `running`; stops a run that needs more than the event budget with `budget_exceeded` and no result; reports slots left held when a run drains | the lab runtime, the Worker entry, the CLI; all gates |
| `SessionOptions`, `DEFAULT_EVENT_BUDGET`, `DEFAULT_SLICE_EVENTS` | Event budget per run (5 million, PLAN 9.4) and events per slice | the lab runtime |
| `ToEngine`, `FromEngine`, `RunMode` | The messages in and out; modes `play` (a snapshot after every slice), `skip` and `grade` (progress and result only). Pacing and throttling of snapshots (PLAN: about 10 Hz, at most 200 tokens) belong to the host; the MVP Play replays the S-021 recording (`docs/design/lab-flow.md` section 2), so `play` here is the later live mode. In a result, `t` is the end time when a time limit ended the run and the last event time when it drained | the Worker entry, the UI (by messages) |
| `RunModel`, `ModelFactory` | What the lab runtime supplies: kernel, end time, `snapshot()`, `result()`, `leaks()` (called only when the run drained before its end time; the model must list every `Pool` it created that still has `busy` or `waiting` above 0, and every `Gate` with parked processes) | the lab runtime |

### Metrics recorder (MP 4.5, PLAN 9.1 V2)

Components record through probes and never compute a metric themselves, so a metric means the same everywhere. Time is simulated seconds in 1 s buckets, and latencies and percentiles are in seconds (the lab runtime converts to ms). A window `[from, to)` selects the whole buckets inside it and rates divide by the span of those buckets, so a window whose ends are multiples of the bucket width is exact. Gauges must be carried to the end of the run with `Recorder.close(endTime)` before a final window is read; a gauge's mean over a partial last bucket is over the time it covers. A level that is set and replaced at the same instant still counts towards its `max`, so set a level only when it is settled. Percentiles use a log-bucketed histogram: at most 0.4% relative error for normal numbers (the MP bound is 1%), nearest-rank, no logarithm, so Node and Chromium agree (not yet checked in a browser spec).

Rules for callers: every `arrive` is matched by one `finish`, and every `offer` by one `finish` (a `finish` without one throws); a logical request is finished once, as `ok` only if its first successful reply came in time (the probe does not know the deadline); a request still open at the end of a time-limited run is not in the logical latency. Invariants hold at a stated boundary: goodput is at most throughput at the client-facing node; amplification is at least 1 only at a node every logical request must pass (behind a cache or a limiter it can be below 1); Little's law (`little`) is NaN unless the run drained.

| Export | What | Used by |
| --- | --- | --- |
| `Recorder` | One run's series in creation order: `node(id, slots)`, `edge(from, to)`, `logical`, `counter`, `gauge`, `latency`, `amplification(node, from, to)`, `close(endTime)`, `record()` | G1 to G3 (every component); the lab runtime |
| `NodeProbe`, `NodeMetrics`, `AttemptOutcome` | The standard series of a node: `arrive(t)`, `finish(t, sojourn, outcome)`, gauges `busy`, `queueLength`, `inFlight`; `metrics(from, to)` gives throughput, attempt error rate, utilization (busy over slots), queue length, in flight, p50, p95, p99; `little(endTime)`. A `rejected` attempt is counted as completed and failed but kept out of the node's latency; `shed(t)` records a refusal at the door (arrived, completed, rejected) without touching `inFlight`, so its max stays at the real occupancy; `metrics` also gives `shedRate` (rejected over arrived). `queue_age` is not recorded yet: it grows between events, so it needs a sampling rule (S-106) | G1 to G3 |
| `LogicalProbe`, `LogicalMetrics`, `LogicalOutcome` | The client's view: `offer(t)` for a new logical request, `finish(t, latency, outcome)` once per request; offered, goodput (only `ok`, counted once), error rate, latency over finished requests (a timeout counts at its deadline) | G1 to G3 (clients) |
| `LittleCheck` | `L`, `lambda`, `W` and the relative error of Little's law for one boundary over a run that started and ended empty (PLAN 9.1 V2: within 2%) | the validation suite (S-040) |
| `RunRecord` | The whole run as plain data (counters per bucket, gauge mean and max per bucket, latency count and p50, p95, p99 per bucket; the last bucket holds events at exactly the end time); `structuredClone`-able. This is what the Play replay reads (`docs/design/lab-flow.md` section 2) | the lab runtime (S-050), the UI (S-063a) |
| `Counter`, `Gauge`, `LatencySeries` | Types of the series behind the probes; custom series (cache hits, replica lag) come from `recorder.counter(owner, name)` and the like | G1 (cache hit ratio), G3 (queue age) |

### Registry (ADR 0003 #1)

| Export | What | Used by |
| --- | --- | --- |
| `Registry` | Component types by id: `register(module, trust)`, `get`, `list`. Registration checks the descriptor | all gates; G4 registers from outside the packages |
| `Trust`, `RegistryEntry` | `curated` (in the list the catalog is generated from) or `unverified` (sandbox). The registry cannot check the claim: only the code that builds the curated list may pass `curated` | G4, the sandbox report |
| `ComponentModule` | `{ descriptor, create(env) => Behavior }`: what a component exports | all gates |
| `ComponentDescriptor`, `Parameter`, `Metric`, `Honesty`, `Unit` | The descriptor types; they mirror `contract/descriptor.schema.json` | all gates; the catalog build (not written yet) |
| `ParamValue`, `ResolvedParams` | A parameter value and the values after defaults were applied | all gates |
| `NodeEnv` | What `create` receives: `id`, `kernel`, `recorder`, `traffic`, `pool(name, capacity, order?)` and `gate(name)` (tracked by `Network.leaks()`; create pools and gates only through them), `params`, `downstream` (filled when edges are added, so read it when a request arrives), `rng(purpose)` | all gates |
| `Network` | One run's topology: `add(id, type, params)`, `connect(from, to)` (edge order is call order), `node`, `nodes`, `recorder`, `traffic`, `leaks()` (every tracked pool still holding or waiting, every gate with parked processes); constructor `(kernel, registry, seed, { recorder?, traffic? })`. Cycles and duplicate edges are not rejected | all gates; the sandbox (G4) |
| `checkDescriptor(descriptor)` | The checks JSON Schema cannot do (ids unique, `min <= max`, default inside range or enum), the honesty block's shape, and the schema's structure so a malformed descriptor gives problems, not a crash (rules D01 to D09, `contract/RULES.md`). Does not check that an evidence id names a real test | the catalog build (S-010b, not written yet) |
| `resolveParams(descriptor, given)` | Fill defaults, reject unknown parameters (C13) and values outside the range (C04); never clamps | `Network`; the lab runtime (not written yet) |
| `Problem`, `RegistryError` | `{ rule, path, message }` and the error that carries a list of them | `Network`, `Registry`; the lab runtime and CLI (not written yet) |

### Test and measurement helpers (not part of the 1.0.0 API)

Written for spike A (S-003) and used by the oracle tests and the browser benchmark. They are removed from the entry point, or moved to a test-only path, before the freeze.

| Export | What |
| --- | --- |
| `runMMcCallbacks`, `runMMcProcesses`, `runTandemProcesses` | The same M/M/c station in callback and process style, and a three-station tandem |
| `checkMMcConfig`, `MMcConfig`, `MMcResult`, `RunSummary` | Their configuration check and result types |
