import type { ComponentModule } from "@sdsim/engine";
import { serverBehavior } from "../server.ts";

/** Most requests that may wait for a connection; the contract's pools are small, so this is never the limit of a lab. */
const WAITING_ROOM = 100_000;

/**
 * The database: a pool of `pool` connections, each serving one query at a time for a read time or a write
 * time (exponentially distributed around `read_ms` and `write_ms`), with one first-come line for a free
 * connection. More connections always mean more parallelism here, never less speed: how a real database
 * slows down when it is given too many is a separate, illustrative behavior (S-025b, A-M4).
 *
 * A write is **committed** when its service ends, before the answer is sent and whether or not the caller
 * still waits (MP 4.2): the run's counter `<id>/commits` counts them, which is what a duplicate-effect check
 * (S-023b) compares against what clients tried.
 */
export const db: ComponentModule = {
  descriptor: {
    kind: "component",
    id: "db",
    label_key: "component.db",
    description_key: "component.db.description",
    parameters: [
      {
        id: "pool",
        label_key: "param.pool",
        kind: "integer",
        unit: "count",
        min: 1,
        max: 1024,
        default: 10,
      },
      {
        id: "read_ms",
        label_key: "param.read-ms",
        kind: "number",
        unit: "ms",
        min: 0.01,
        max: 100_000,
        default: 20,
      },
      {
        id: "write_ms",
        label_key: "param.write-ms",
        kind: "number",
        unit: "ms",
        min: 0.01,
        max: 100_000,
        default: 30,
      },
    ],
    metrics: [
      {
        id: "throughput_rps",
        label_key: "metric.throughput-rps",
        unit: "rps",
        aggregates: ["mean"],
      },
      {
        id: "attempt_error_rate",
        label_key: "metric.attempt-error-rate",
        unit: "fraction",
        aggregates: ["mean"],
      },
      {
        id: "utilization",
        label_key: "metric.utilization",
        unit: "fraction",
        aggregates: ["mean", "max"],
      },
      {
        id: "queue_length",
        label_key: "metric.queue-length",
        unit: "count",
        aggregates: ["mean", "max"],
      },
      {
        id: "in_flight",
        label_key: "metric.in-flight",
        unit: "count",
        aggregates: ["mean", "max"],
      },
      { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean", "p99"] },
    ],
    honesty: {
      label: "modeled",
      evidence: ["V1.db.pool", "V1.db.mixed-service", "V10.db.commit-point"],
    },
  },
  create: (env) => {
    const commits = env.recorder.counter(env.id, "commits");
    return serverBehavior(env, {
      slots: env.params["pool"] as number,
      serviceMs: env.params["read_ms"] as number,
      writeServiceMs: env.params["write_ms"] as number,
      serviceCv: 1,
      queueLimit: WAITING_ROOM,
      discipline: "fifo",
      onServed: (request, now) => {
        if (request.write === true) commits.add(now);
      },
    });
  },
};
