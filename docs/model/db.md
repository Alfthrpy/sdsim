# Model: `db`

Status: S-025a. Honesty label: **modeled** for the pool as a set of servers with a read/write service mix (V1 oracles below) and for the commit point of a write (a V10 behavior check tied to MP 4.2, not a queueing oracle: the duplicate-effect proof, a timeout after commit followed by a retry, arrives with S-023b and V4(c)); the times a learner sets are illustrative. What this version does **not** model is listed under Limits: no contention past a pool size, no CPU cores, no replicas, no connection setup cost.

## What it does

The database is one `service`-style server (`packages/components/src/server.ts`) with `pool` connections:

1. A query takes a free connection, or waits in one first-come line.
2. It is served for an exponentially distributed time with mean `read_ms` (a read) or `write_ms` (a write); reads and writes come from the client's `traffic.read_share`.
3. When the service ends, the query is **served**: a write is **committed** at that instant (MP 4.2: a write's effect is applied when the downstream node finishes serving it, whether or not the caller still waits). The run's counter `<db id>/commits` counts committed writes.
4. The connection is given back and the query is answered `ok`.

The line for a connection holds at most 100,000 waiting queries (an engine safety limit, not a parameter and not a lab behavior); the db answers `ok` to every query it takes, and rejects only past that limit. A client timeout does not cancel a query (MP 4.2), so a query nobody waits for still uses its connection and still commits.

## Parameters

| Parameter | Range | Default | Note |
| --- | --- | --- | --- |
| `pool` | 1 to 1024 | 10 | connections = slots |
| `read_ms` | 0.01 to 100000 | 20 | mean service time of a read |
| `write_ms` | 0.01 to 100000 | 30 | mean service time of a write |

The service time is exponential (cv 1) for both; the descriptor has no cv.

## For components that call the db

A write is recognised by `request.write === true` on the request object passed to `call`. A component that builds a new request for its db call (the cache, S-024) must copy `write` (and the key), or its writes become reads: served at `read_ms` and never counted as commits.

## Limits (what is not in this version)

- **More connections do not slow it down in this model.** A real database slows down when given too many connections (sources in the `sdlab` registry: `pg-wiki-number-of-connections`, `hikaricp-about-pool-sizing`); here `pool` only adds parallelism. That contention is illustrative and is S-025b (A-M4). The lesson "more is not faster" cannot be practised yet.
- **No `cores` and no `index_count`.** Three sdlab specs write db parameters the catalog does not have: `single-machine-limits` and `connection-pooling` (`cores`), `indexes-query-basics` (`index_count`). They fail check C13 here. Under OD-5 and S-104 `sdsim` adds none of them: `sdlab` reduces the Unit 0 labs to one on threads and pool only. No CPU model exists (MP: left out).
- **No connection setup cost** (G10 in `docs/lab-matrix.md`: deferred, no ticket; under OD-5 the Unit 0 lab does not practise it).
- **The service-time shape is fixed** (exponential), so the db's p99 is about 4.6 times its mean even with no load (92 ms for `read_ms` 20): a p99 target close to a few times the service time rewards that constant, not a real database. Utilization does not depend on the shape (it is the arrival rate times the mean service time over the connections). Labs with such a target stay illustrative.
- **Overload does not heal.** Past full load the line only grows, and queries whose clients timed out keep their turn and their connection (MP 4.2), so goodput stays near zero until the load drops far below capacity.
- **The 100,000-query waiting room can fill** at the contract's highest rates: past it the db rejects, and a rejected write does not commit (tested).
- **No replicas, partitions, quorum** (S-025c and later).
- **No idempotency**: a retried write that timed out after its commit commits twice; the duplicate-effect metric arrives with S-023b.
- **No `queue_age`** (S-106).

## Evidence (`packages/components/test/db.test.ts`)

| Evidence id | Oracle |
| --- | --- |
| `V1.db.pool` | Reads only, 4 connections at rho 0.8: M/M/4 (Erlang C) mean within 3% (a separate, non-evidence test checks that more connections do not slow the same load down, over five seeds with the same random numbers) |
| `V1.db.mixed-service` | One connection, 75% reads of 0.5 s and 25% writes of 1.5 s at 0.8 rps: M/G/1 Pollaczek-Khinchine, W = 2.25 s, within 4% over 10 seeds of 48,000 queries (about 3 standard errors); utilization 0.6 within 5% on every seed; the mean follows the mix. With 4 connections (the caching lab's db alone, 90% reads of 20 ms, 10% writes of 30 ms) utilization is `lambda E[S] / c` within 3%; there is no oracle for the mean wait of a mixed load at several connections (no closed form; a Ciw cross-check would add one) |
| `V10.db.commit-point` | With a client timeout of 100 ms and writes of 2 s, almost every client gives up and every write still commits; reads commit nothing; commits equal completed attempts when all queries are writes |
