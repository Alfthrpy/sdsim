import {
  call,
  hold,
  reply,
  spawn,
  zipfSampler,
  type ComponentModule,
  type NodeEnv,
  type Outcome,
  type Process,
} from "@sdsim/engine";

/**
 * The users: open-loop Poisson arrivals at the rate the lab's `traffic.schedule` says, each request a read
 * or a write (`traffic.read_share`) for a key drawn from a Zipf law (`traffic.keys`, `traffic.skew`), sent to
 * the first downstream edge. Every logical request has one attempt in this version (retries come with
 * S-023b) and one timeout; what the client sees is recorded as the run's logical series.
 *
 * Open loop: the next arrival does not wait for the answer to an earlier request, so an overloaded system
 * is offered the same load however slow it gets (that is what makes a queue grow without bound).
 *
 * A timed-out request is finished at its deadline with the deadline as its latency (censored), and the work
 * it started downstream goes on (MP 4.2: no cancellation); an answer that comes after the deadline is
 * dropped by the client, and one that comes at exactly the deadline is late (the deadline event is
 * scheduled first).
 */
function startClient(env: NodeEnv): void {
  const { kernel, traffic } = env;
  const timeoutS = (env.params["timeout_ms"] as number) / 1000;
  const keyOf = zipfSampler(traffic.keys, traffic.skew, env.rng("keys"));
  const arrivals = env.rng("arrivals");
  const mix = env.rng("mix");
  const logical = env.recorder.logical;
  const steps = traffic.schedule;
  let nextId = 0;

  const issue = (): void => {
    const born = kernel.now;
    logical.offer(born);
    const target = env.downstream[0];
    if (target === undefined) {
      logical.finish(born, 0, "error"); // nobody to call
      nextId++;
      return;
    }
    env.recorder.edge(env.id, target.id).add(born);
    const request = { id: nextId++, key: keyOf(), write: mix.uniform() >= traffic.readShare };
    let settled = false;
    kernel.schedule(timeoutS, () => {
      if (settled) return;
      settled = true;
      logical.finish(kernel.now, timeoutS, "deadline");
    });
    spawn(
      kernel,
      (function* (): Process {
        const outcome: Outcome = yield call(target, request);
        if (settled) return;
        settled = true;
        logical.finish(
          kernel.now,
          kernel.now - born,
          outcome === "ok" ? "ok" : outcome === "rejected" ? "shed" : "error",
        );
      })(),
    );
  };

  /** Piecewise-constant Poisson process: a gap that would cross a step is dropped and redrawn at the step (memoryless). */
  const source = function* (): Process {
    let step = -1; // index of the step in force; -1 before the first one
    for (;;) {
      while (step + 1 < steps.length && (steps[step + 1] as { at_s: number }).at_s <= kernel.now)
        step++;
      const rate = step < 0 ? 0 : (steps[step] as { rate: number }).rate;
      const changeAt =
        step + 1 < steps.length ? (steps[step + 1] as { at_s: number }).at_s : Infinity;
      if (rate === 0) {
        if (changeAt === Infinity) return;
        yield hold(changeAt - kernel.now);
        continue;
      }
      const gap = arrivals.exponential(rate);
      if (kernel.now + gap >= changeAt) {
        yield hold(changeAt - kernel.now);
        continue;
      }
      yield hold(gap);
      issue();
    }
  };

  // The edges are added after the nodes, so start once the run begins, not while it is being built.
  kernel.schedule(0, () => spawn(kernel, source()));
}

export const client: ComponentModule = {
  descriptor: {
    kind: "component",
    id: "client",
    label_key: "component.client",
    description_key: "component.client.description",
    parameters: [
      {
        id: "timeout_ms",
        label_key: "param.timeout-ms",
        kind: "number",
        unit: "ms",
        min: 50,
        max: 30_000,
        default: 2000,
      },
      {
        id: "retries",
        label_key: "param.retries",
        kind: "integer",
        unit: "count",
        min: 0,
        max: 0,
        default: 0,
      },
    ],
    metrics: [
      { id: "offered_rps", label_key: "metric.offered-rps", unit: "rps", aggregates: ["mean"] },
      { id: "goodput_rps", label_key: "metric.goodput-rps", unit: "rps", aggregates: ["mean"] },
      { id: "error_rate", label_key: "metric.error-rate", unit: "fraction", aggregates: ["mean"] },
      {
        id: "latency_p50",
        label_key: "metric.latency-p50",
        unit: "ms",
        aggregates: ["mean", "p99"],
      },
      {
        id: "latency_p95",
        label_key: "metric.latency-p95",
        unit: "ms",
        aggregates: ["mean", "p99"],
      },
      {
        id: "latency_p99",
        label_key: "metric.latency-p99",
        unit: "ms",
        aggregates: ["mean", "p99"],
      },
      {
        id: "in_flight",
        label_key: "metric.in-flight",
        unit: "count",
        aggregates: ["mean", "max"],
      },
    ],
    honesty: {
      label: "modeled",
      evidence: [
        "V1.client.poisson",
        "V1.client.schedule",
        "V1.client.read-share",
        "V1.client.zipf",
        "V1.client.timeout-censoring",
      ],
    },
  },
  create: (env) => {
    startClient(env);
    return function* () {
      yield reply("rejected"); // a client accepts no requests
    };
  },
};
