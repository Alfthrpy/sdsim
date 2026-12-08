import type { ComponentModule } from "@sdsim/engine";
import { asDiscipline, serverBehavior, sharedParameters, type DownstreamMode } from "../server.ts";

/**
 * The application server (G1/G2): `instances` x `threads` slots in one line (a load balancer that spreads
 * requests evenly is assumed), a sampled service time, and synchronous calls to its downstream edges while the
 * thread is held.
 */
export const apiServer: ComponentModule = {
  descriptor: {
    kind: "component",
    id: "api-server",
    label_key: "component.api-server",
    description_key: "component.api-server.description",
    parameters: [
      {
        id: "instances",
        label_key: "param.instances",
        kind: "integer",
        unit: "count",
        min: 1,
        max: 64,
        default: 1,
      },
      {
        id: "threads",
        label_key: "param.threads",
        kind: "integer",
        unit: "count",
        min: 1,
        max: 1024,
        default: 16,
      },
      ...sharedParameters,
      {
        id: "downstream",
        label_key: "param.downstream",
        kind: "enum",
        unit: "none",
        values: ["until-answer", "fan-out"],
        default: "until-answer",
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
        "V1.api-server.mmc",
        "V1.api-server.sync-holding",
        "V1.api-server.until-answer",
        "V1.api-server.fan-out",
      ],
    },
  },
  create: (env) =>
    serverBehavior(env, {
      slots: (env.params["instances"] as number) * (env.params["threads"] as number),
      serviceMs: env.params["service_ms"] as number,
      serviceCv: env.params["service_cv"] as number,
      queueLimit: env.params["queue_limit"] as number,
      discipline: asDiscipline(env.params["discipline"]),
      downstream: env.params["downstream"] as DownstreamMode,
    }),
};
