# Model: `db`

Status: S-025a. Honesty label: **modeled** for the pool as a set of servers with a read/write service mix (evidence below); the times a learner sets are illustrative. What this version does **not** model is listed under Limits: no contention past a pool size, no CPU cores, no replicas, no connection setup cost.

## What it does

The database is one `service`-style server (`packages/components/src/server.ts`) with `pool` connections:

1. A query takes a free connection, or waits in one first-come line.
2. It is served for an exponentially distributed time with mean `read_ms` (a read) or `write_ms` (a write); reads and writes come from the client's `traffic.read_share`.
3. When the service ends, the query is **served**: a write is **committed** at that instant (MP 4.2: a write's effect is applied when the downstream node finishes serving it, whether or not the caller still waits). The run's counter `<db id>/commits` counts committed writes.
4. The connection is given back and the query is answered `ok`.

The line for a connection is never bounded below 100,000 waiting queries (not a parameter), and the db never answers `error` or `rejected` on its own; a client timeout does not cancel a query (MP 4.2), so a query nobody waits for still uses its connection and still commits.

## Parameters

| Parameter | Range | Default | Note |
| --- | --- | --- | --- |
| `pool` | 1 to 1024 | 10 | connections = slots |
| `read_ms` | 0.01 to 100000 | 20 | mean service time of a read |
| `write_ms` | 0.01 to 100000 | 30 | mean service time of a write |

The service time is exponential (cv 1) for both; the descriptor has no cv.

## Limits (what is not in this version)

- **More connections are never slower.** In a real database too many connections slow everything down; here `pool` only adds parallelism. That contention is illustrative and is S-025b (A-M4). The lesson "more is not faster" cannot be practised yet.
- **No `cores`.** `sdlab` `connection-pooling/lab.yaml` writes a `cores` parameter for this node, provisionally and marked illustrative there; the catalog has none, so that spec fails check C13 until S-025b defines it (or `sdlab` drops it). No CPU model exists (MP: left out).
- **No connection setup cost** (G10 in `docs/lab-matrix.md`).
- **No replicas, partitions, quorum** (S-025c and later).
- **No idempotency**: a retried write that timed out after its commit commits twice; the duplicate-effect metric arrives with S-023b.
- **No `queue_age`** (S-106).

## Evidence (`packages/components/test/db.test.ts`)

| Evidence id | Oracle |
| --- | --- |
| `V1.db.pool` | Reads only, 4 connections at rho 0.8: M/M/4 (Erlang C) mean within 3%; more connections never make the same load slower |
| `V1.db.mixed-service` | One connection, 75% reads of 0.5 s and 25% writes of 1.5 s at 0.8 rps: M/G/1 Pollaczek-Khinchine, W = 2.25 s, within 4%; utilization 0.6 within 5% on every seed; the mean follows the mix |
| `V1.db.commit-point` | With a client timeout of 100 ms and writes of 2 s, almost every client gives up and every write still commits; reads commit nothing; commits equal completed attempts when all queries are writes |
