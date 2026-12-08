# Model: `service` and `api-server`

Status: S-022. Honesty label: **modeled** for the queueing structure (evidence below), **illustrative** for every number a learner types in (service times, thread counts): a real server's service time is not exponential and its threads do not share one perfect line.

Both components are one mechanism (`packages/components/src/server.ts`, `serverBehavior`) with two descriptors. `service` is the leaf version (it does its own work and answers `ok`; the database and any other plain server build on it). `api-server` is the same server with `instances x threads` slots that also calls its downstream edges.

## What one request does

1. It arrives. If every slot is busy and `queue_limit` requests already wait, it is answered `rejected` at once (no service, no downstream, not part of the node's latency).
2. Otherwise it takes a slot, waiting in one line if none is free. The line is FIFO or LIFO (`discipline`); a freed slot goes to the next waiter at the same simulated time (no barging).
3. It works for one sampled service time: mean `service_ms`, coefficient of variation `service_cv`.
4. `api-server` only: it calls its downstream edges **while still holding the slot** (a synchronous call), then releases the slot.
5. It answers `ok`, or `error` when the downstream part failed.

The node never times a request out. A client timeout does not cancel work already in the node (MP 4.2); the node records no `timeout` outcome. A request that nobody waits for any more still uses its slot to the end.

## Downstream (`downstream`, api-server only)

- `until-answer` (default, ADR 0003 #4): call the edges in the order they were added. A reply of `miss` means "not here, ask the next edge" (a cache that does not have the key); the first reply that is not `miss` ends the walk: `ok` makes the request `ok`, anything else makes it `error`. If every edge misses, the request is `error`. There is no fallback after a failure: retrying and falling back are policies on an edge, not behavior of the node.
- `fan-out`: call all edges at once and wait for all of them. The request is `ok` only if every branch answered `ok`. Branches still running are not cancelled.

## Parameters

| Parameter | Component | Range | Default | Note |
| --- | --- | --- | --- | --- |
| `servers` | service | 1 to 1024 | 1 | slots |
| `instances` | api-server | 1 to 64 | 1 | with `threads`: slots = `instances x threads`, one shared line |
| `threads` | api-server | 1 to 1024 | 16 | per instance |
| `service_ms` | both | 0.01 to 100000 | 10 | mean of the service time |
| `service_cv` | both | 0.2 to 5 | 1 | 1 is exponential |
| `queue_limit` | both | 0 to 100000 | 100000 | requests that may wait; 0 means none; the default is "unbounded" for any lab that fits a phone |
| `discipline` | both | fifo, lifo | fifo | |
| `downstream` | api-server | until-answer, fan-out | until-answer | |

There is no separate concurrency-limit parameter: a limit on requests inside the node is `slots + queue_limit`, so `queue_limit` already is that knob (M/M/1/K with K = 1 + `queue_limit`).

## Choices that the numbers depend on

- **One line for all instances.** `instances x threads` slots share one queue, as if a load balancer sent each request to the instance that is free. A real balancer that spreads blindly (round robin, random) gives a longer wait at the same load. Illustrative.
- **Service time.** Built from exponential draws only (`meanCvSampler`): exponential at cv 1, an Erlang mixture below 1, a two-phase hyperexponential above 1. It matches the mean and the cv exactly, nothing more, so the Pollaczek-Khinchine mean is exact and the tail is not that of any particular real distribution. Deterministic service (M/D/1) is not reachable: the smallest cv is 0.2.
- **Time unit.** Simulated seconds inside; parameters in ms are converted in one place.
- **What is recorded** (through the run's recorder, `recorder.node(id, slots)`): arrivals, completions, errors, rejected, `busy`, `queue_length`, `in_flight`, latency. Not recorded yet: `queue_age` (the age of the oldest waiter grows between events, so it needs a defined sampling rule; ticket S-106), and CPU or memory (not modeled).
- **Leaks.** The slots come from `NodeEnv.pool`, so a drained run that left a slot held shows up in `Network.leaks()`.

## Evidence (`packages/components/test/oracles.test.ts`)

Each descriptor cites ids that are the titles of `describe` blocks there, and `descriptors.test.ts` checks that they exist. Seeds 1 to 10, 30000 requests each, the first 3000 discarded; pooled mean within 2% (PLAN 9.1 allows 5%), each seed within 5% or 10% as noted in the test.

| Evidence id | Oracle |
| --- | --- |
| `V1.service.mmc` | M/M/1 mean and p99 (`ln(100) / (mu - lambda)`), M/M/4 mean (Erlang C); the node's own utilization, mean queue length and Little's law |
| `V1.service.mg1` | Pollaczek-Khinchine for cv 0.5, 1 and 2 (cv 2 allows 3% pooled and 20% per seed: the mean of one seed is noisy at that tail) |
| `V1.service.mm1k` | Share of arrivals rejected with a bounded line: `(1 - rho) rho^K / (1 - rho^(K+1))`, within 3% |
| `V1.service.erlang-b` | `queue_limit` 0: blocking is Erlang B, within 3% |
| `V1.service.lifo` | LIFO keeps the M/M/1 mean and has a clearly longer p99 than FIFO |
| `V1.api-server.mmc` | 2 instances x 2 threads behave as one M/M/4 |
| `V1.api-server.sync-holding` | One thread held across a call: M/G/1 with service `Exp + Exp`, exact P-K mean; utilization counts the wait for the callee |
| `V1.api-server.until-answer` | A miss goes to the next edge (tandem: delay, fixed time, M/M/1); an `ok` or an `error` stops the walk; all-miss is `error` |
| `V1.api-server.fan-out` | Latency of k parallel exponential branches is `H_k`, k = 1, 2, 3, 5; one failing branch fails the request |

Not covered, on purpose: a thread that blocks on a **finite** downstream pool has no closed form, so that case is not claimed as modeled until it is cross-checked against an independent simulator (Ciw, V3). The api-server is labelled `modeled` for the structures above only.
