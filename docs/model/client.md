# Model: `client`

Status: S-023a. Honesty label: **modeled** (evidence below) for arrivals, mix, keys and timeout; the numbers a learner sets are illustrative.

The client is the users of a lab: where requests come from, and the place where the learner-visible metrics are measured (goodput, error rate, latency).

## What it does

- **Arrivals.** Open loop, Poisson, at the rate of `traffic.schedule`: `[{at_s, rate}, ...]` are **steps**: from `at_s` the rate is `rate` per second until the next step (a ramp is written as several steps). Before the first step the rate is 0; the last rate stays until the run ends. A rate of 0 offers nothing. A gap that would cross a step is redrawn at the step (exact, because exponential gaps are memoryless). Open loop means the next arrival never waits for an answer, so an overloaded system keeps being offered the same load.
- **Read or write.** Each request is a write with probability `1 - traffic.read_share` (default: all reads).
- **Key.** Each request carries a key index from a Zipf law over `traffic.keys` keys with exponent `traffic.skew` (default 1000 keys, uniform); key 0 is the hottest. Key and arrival times come from separate seeded streams, so changing the rate does not change which keys are drawn.
- **Destination.** The first downstream edge. A client with no edge fails every request at once.
- **Timeout** (`timeout_ms`, 50 to 30000). One attempt per request. At the deadline the request ends as failed with the deadline as its latency (censored, MP 4.5), so a request that timed out is never dropped from the statistics. The latency alone is capped at the timeout, though: a shorter `timeout_ms` lowers p99 and raises `error_rate`, so a latency target must be paired with an `error_rate` or `goodput_rps` target (rule C12; `docs/lab-matrix.md`). The work already started downstream is not cancelled (MP 4.2). An answer after the deadline is ignored; one at exactly the deadline is late (when the two times are equal in floating point: the deadline event is scheduled first, but a time built as 0.1 + 0.2 is not equal to 0.3) (tested with a node that holds exactly the timeout).
- **Outcome for the client.** `ok` is goodput; `rejected` is counted as shed (and failed); `error` and `miss` are failures; the deadline is a failure.
- **Retries.** `retries` exists (the lab specs write it) but its range is 0 to 0 until S-023b adds retries, backoff, jitter and budgets; widening a range is a minor contract change.

## What is recorded

Through the run's recorder: the logical series (offered, goodput, failed, shed, in flight, latency), and a counter for the edge to the first node. Metrics of the descriptor: `offered_rps`, `goodput_rps`, `error_rate`, `latency_p50`, `latency_p95`, `latency_p99`, `in_flight`. One client per run: two would share the logical series.

## Limits

- **Shed and fast-failed requests are in the latency.** MP 4.5 defines the logical latency over all logical requests, so a request refused at the door ends at once and counts near 0 s: a node that sheds most of its load can show a low client p50 while its own latency (which leaves refused attempts out) stays high. A target on latency under shedding must be paired with `error_rate` or `goodput_rps` and the error ceiling must be tight (S-108 records this).
- **Poisson arrivals are smooth.** Real traffic is burstier; a design tuned on Poisson can misjudge a bursty one. There is no think time and no session behaviour.
- **No retries yet.** The descriptor accepts `retries` only as 0; it covers no retry behaviour until S-023b.
- **Cost.** Each request leaves its deadline event in the queue until the deadline (the kernel cannot cancel), one extra event per request.

- A schedule step is a jump, not a linear ramp. The contract says only "sorted by time"; two steps at the same time are allowed and the last one wins.
- Whatever sdlab means by a rate that goes from 80 to 160 at `at_s: 120`, it is a jump here: a lab that wants a ramp writes several steps. (Recorded in `contract/CHANGELOG.md`.)
- One client per run: two would share the logical series and their request ids would collide; the code does not enforce it.
- The latency percentiles come from the log histogram (at most 0.4% relative error).
- A request still open when the run ends is not in the latency; the deadline ends every request within `timeout_ms`, so only the last `timeout_ms` of a run are affected.
- The key table of a skewed law is built when the run is created: about 0.2 s at the limit of 1,000,000 keys.

## Evidence (`packages/components/test/client.test.ts`)

Seeds 1 to 10 for the arrival counts, the dispersion, the schedule windows and the timeout oracle; one fixed seed for the read-share, Zipf, step-at-0 and deadline tests (each deterministic: a given seed always gives the same numbers, so the bar is a check that the law holds, with the sample sizes stated in the tests).

| Evidence id | Oracle |
| --- | --- |
| `V1.client.poisson` | Arrivals over 400 s at 50 rps: the mean is lambda T within 1%; the variance of one-second counts equals their mean (index of dispersion 1, within 8%); an overloaded M/M/1 is offered the same rate late in the run as early |
| `V1.client.schedule` | Arrivals per step window equal rate times length within 2%; zero before the first step and after a zero step; a step at time 0 starts at once |
| `V1.client.read-share` | Share of reads equals `read_share` within 1% (40000 requests); 1 and 0 are all reads and all writes |
| `V1.client.zipf` | Chi-square of key counts against `(i + 1)^-skew / H` over 100 keys at skew 1.2 (below the 99.9% point); skew 0 uniform; the key stream does not depend on the rate |
| `V1.client.timeout-censoring` | Client in front of an M/M/1 at rho 0.5 with a 2 s timeout: the share answered in time is `1 - e^-1`, the error rate `e^-1`, p99 is the timeout and p50 the median of W; the node serves every request, so its utilization stays at 0.5 |
