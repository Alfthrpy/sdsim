# Model: `client`

Status: S-023a. Honesty label: **modeled** (evidence below) for arrivals, mix, keys and timeout; the numbers a learner sets are illustrative.

The client is the users of a lab: where requests come from, and the place where the learner-visible metrics are measured (goodput, error rate, latency).

## What it does

- **Arrivals.** Open loop, Poisson, at the rate of `traffic.schedule`: `[{at_s, rate}, ...]` are **steps**: from `at_s` the rate is `rate` per second until the next step (a ramp is written as several steps). Before the first step the rate is 0; the last rate stays until the run ends. A rate of 0 offers nothing. A gap that would cross a step is redrawn at the step (exact, because exponential gaps are memoryless). Open loop means the next arrival never waits for an answer, so an overloaded system keeps being offered the same load.
- **Read or write.** Each request is a write with probability `1 - traffic.read_share` (default: all reads).
- **Key.** Each request carries a key index from a Zipf law over `traffic.keys` keys with exponent `traffic.skew` (default 1000 keys, uniform); key 0 is the hottest. Key and arrival times come from separate seeded streams, so changing the rate does not change which keys are drawn.
- **Destination.** The first downstream edge. A client with no edge fails every request at once.
- **Timeout** (`timeout_ms`, 50 to 30000). One attempt per request. At the deadline the request ends as failed with the deadline as its latency (censored, MP 4.5), so a short timeout cannot hide slow requests. The work already started downstream is not cancelled (MP 4.2). An answer after the deadline is ignored; one at exactly the deadline is late.
- **Outcome for the client.** `ok` is goodput; `rejected` is counted as shed (and failed); `error` and `miss` are failures; the deadline is a failure.
- **Retries.** `retries` exists (the lab specs write it) but its range is 0 to 0 until S-023b adds retries, backoff, jitter and budgets; widening a range is a minor contract change.

## What is recorded

Through the run's recorder: the logical series (offered, goodput, failed, shed, in flight, latency), and a counter for the edge to the first node. Metrics of the descriptor: `offered_rps`, `goodput_rps`, `error_rate`, `latency_p50`, `latency_p95`, `latency_p99`, `in_flight`. One client per run: two would share the logical series.

## Limits

- A schedule step is a jump, not a linear ramp.
- The latency percentiles come from the log histogram (at most 0.4% relative error).
- A request still open when the run ends is not in the latency; the deadline ends every request within `timeout_ms`, so only the last `timeout_ms` of a run are affected.
- The key table of a skewed law is built when the run is created: about 0.2 s at the limit of 1,000,000 keys.

## Evidence (`packages/components/test/client.test.ts`)

Seeds 1 to 10 unless noted.

| Evidence id | Oracle |
| --- | --- |
| `V1.client.poisson` | Arrivals over 400 s at 50 rps: the mean is lambda T within 1%; the variance of one-second counts equals their mean (index of dispersion 1, within 8%); an overloaded M/M/1 is offered the same rate late in the run as early |
| `V1.client.schedule` | Arrivals per step window equal rate times length within 2%; zero before the first step and after a zero step; a step at time 0 starts at once |
| `V1.client.read-share` | Share of reads equals `read_share` within 1% (40000 requests); 1 and 0 are all reads and all writes |
| `V1.client.zipf` | Chi-square of key counts against `(i + 1)^-skew / H` over 100 keys at skew 1.2 (below the 99.9% point); skew 0 uniform; the key stream does not depend on the rate |
| `V1.client.timeout-censoring` | Client in front of an M/M/1 at rho 0.5 with a 2 s timeout: the share answered in time is `1 - e^-1`, the error rate `e^-1`, p99 is the timeout and p50 the median of W; the node serves every request, so its utilization stays at 0.5 |
