import {
  call,
  callMany,
  hold,
  meanCvSampler,
  reply,
  spawn,
  type Behavior,
  type Node,
  type NodeEnv,
  type Outcome,
  type Parameter,
  type Process,
  type Request,
} from "@sdsim/engine";

/** How an api-server uses its downstream edges for one request. */
export type DownstreamMode = "until-answer" | "fan-out";

export interface ServerOptions {
  /** Requests served at the same time (threads, or instances x threads). */
  readonly slots: number;
  readonly serviceMs: number;
  readonly serviceCv: number;
  /** Most requests that may wait for a slot; the next arrival is rejected. */
  readonly queueLimit: number;
  readonly discipline: "fifo" | "lifo";
  /** `undefined`: a leaf that does its own work and answers `ok` (the generic service). */
  readonly downstream?: DownstreamMode;
  /** Mean service time of a write, in ms; reads (and every request when this is unset) use `serviceMs`. */
  readonly writeServiceMs?: number;
  /**
   * Called when a request has been served, at the instant its own work is done and before it gives the slot back
   * and answers: the commit point of a write (MP 4.2), reached whether or not the caller still waits. For a
   * leaf only: it fires before any downstream call, so it is refused together with `downstream`.
   */
  readonly onServed?: (request: Request, now: number) => void;
}

function* fillBack(target: Node, request: Request): Process {
  yield call(target, { ...request, fill: true });
}

/**
 * The one behavior behind `service` and `api-server` (ADR 0003: one mechanism per behavior, not per name).
 *
 * A request takes a slot (waiting in the line if none is free, or being rejected if the line is full), works
 * for a sampled service time, then calls downstream while still holding the slot (a synchronous call), and
 * gives the slot back just before it answers.
 *
 * Time unit: simulated seconds; parameters in ms are converted here and nowhere else.
 */
export function serverBehavior(env: NodeEnv, options: ServerOptions): Behavior {
  const { kernel, recorder } = env;
  if (options.onServed !== undefined && options.downstream !== undefined) {
    throw new RangeError("onServed is for a leaf: it fires before the downstream calls");
  }
  const pool = env.pool("slots", options.slots, options.discipline);
  const probe = recorder.node(env.id, options.slots);
  const sample = meanCvSampler(options.serviceMs / 1000, options.serviceCv, env.rng("service"));
  const sampleWrite =
    options.writeServiceMs === undefined
      ? sample
      : meanCvSampler(options.writeServiceMs / 1000, options.serviceCv, env.rng("service-write"));

  return function* (request) {
    const arrived = kernel.now;
    const mustWait = pool.busy >= pool.capacity;
    if (mustWait && pool.waiting >= options.queueLimit) {
      probe.shed(arrived); // arrives and is refused in one step: never in flight
      yield reply("rejected");
      return;
    }
    probe.arrive(arrived);
    // The state the pool will be in once the runtime has processed the acquire below.
    probe.busy.set(arrived, pool.busy + (mustWait ? 0 : 1));
    probe.queueLength.set(arrived, pool.waiting + (mustWait ? 1 : 0));
    yield pool.acquire();

    yield hold(request.write === true ? sampleWrite() : sample());
    options.onServed?.(request, kernel.now);

    let outcome: Outcome = "ok";
    const downstream = env.downstream;
    if (options.downstream === "fan-out" && downstream.length > 0) {
      const result: Outcome = yield callMany(downstream, request, downstream.length);
      outcome = result === "ok" ? "ok" : "error";
    } else if (options.downstream === "until-answer" && downstream.length > 0) {
      // Edge order until one answers; `miss` means "not here, ask the next". Any answer other than ok is
      // this node's failure: the node has no fallback of its own.
      outcome = "error";
      const missed: Node[] = [];
      for (const target of [...downstream]) {
        const result: Outcome = yield call(target, request);
        if (result === "miss") {
          missed.push(target);
          continue;
        }
        outcome = result === "ok" ? "ok" : "error";
        break;
      }
      // Look-aside: a read that a later edge answered is offered back to the nodes that said `miss`, as a
      // process of its own (the answer to the client does not wait for it; nothing is held meanwhile).
      if (outcome === "ok" && request.write !== true) {
        for (const target of missed) spawn(kernel, fillBack(target, request));
      }
    }

    const done = kernel.now;
    pool.release();
    probe.busy.set(done, pool.busy);
    probe.queueLength.set(done, pool.waiting);
    probe.finish(done, done - arrived, outcome === "ok" ? "ok" : "error");
    yield reply(outcome);
  };
}

const num = (
  id: string,
  kind: "number" | "integer",
  unit: "ms" | "count" | "none",
  min: number,
  max: number,
  dflt: number,
): Parameter => ({
  id,
  label_key: `param.${id.replaceAll("_", "-")}`,
  kind,
  unit,
  min,
  max,
  default: dflt,
});

/** Parameters the generic service and the api-server share (R7 names; unit suffixes). */
export const sharedParameters: readonly Parameter[] = [
  num("service_ms", "number", "ms", 0.01, 100_000, 10),
  num("service_cv", "number", "none", 0.2, 5, 1),
  num("queue_limit", "integer", "count", 0, 100_000, 100_000),
  {
    id: "discipline",
    label_key: "param.discipline",
    kind: "enum",
    unit: "none",
    values: ["fifo", "lifo"],
    default: "fifo",
  },
];

export const asDiscipline = (value: unknown): "fifo" | "lifo" =>
  value === "lifo" ? "lifo" : "fifo";
