import type { ComponentModule } from "@sdsim/engine";
import { asDiscipline, serverBehavior, sharedParameters } from "../server.ts";

/**
 * The generic service node (G1/G3): `servers` identical slots, one line of waiters, a sampled service time,
 * and an optional bound on the line. It has no downstream: it does its own work and answers `ok`.
 */
export const service: ComponentModule = {
  descriptor: {
    kind: "component",
    id: "service",
    label_key: "component.service",
    description_key: "component.service.description",
    parameters: [
      {
        id: "servers",
        label_key: "param.servers",
        kind: "integer",
        unit: "count",
        min: 1,
        max: 1024,
        default: 1,
      },
      ...sharedParameters,
    ],
    metrics: [
      {
        id: "throughput_rps",
        label_key: "metric.throughput-rps",
        unit: "rps",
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
      evidence: [
        "V1.service.mmc",
        "V1.service.mg1",
        "V1.service.mm1k",
        "V1.service.erlang-b",
        "V1.service.lifo",
      ],
    },
  },
  create: (env) =>
    serverBehavior(env, {
      slots: env.params["servers"] as number,
      serviceMs: env.params["service_ms"] as number,
      serviceCv: env.params["service_cv"] as number,
      queueLimit: env.params["queue_limit"] as number,
      discipline: asDiscipline(env.params["discipline"]),
    }),
};
