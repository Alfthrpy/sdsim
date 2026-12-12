// Builds and records one run of a lab spec. Runs inside the Worker; it has no DOM and no wall clock.
//
// This is the web app's stand-in until the lab runtime (S-050) exists: it maps a spec to an engine
// Network, applies the learner's edits within `allowed_edits`, and reads the series and target values
// from the recorder. When S-050 lands, `factory` and `evaluate` move there and this file shrinks to a
// call into it.

import {
  Kernel,
  Network,
  Registry,
  type ModelFactory,
  type Problem,
  type Recorder,
  type RunModel,
} from "@sdsim/engine";
import { apiServer, cache, cacheHitRatio, client, db, service } from "@sdsim/components";
import type { Edit, LabSpec, NodeSeries, ParamValue, Recording, Target } from "./types.ts";

const MODULES = [client, service, apiServer, cache, db];

const HONESTY: Readonly<Record<string, string>> = Object.fromEntries(
  MODULES.map((m) => [m.descriptor.id, m.descriptor.honesty.label]),
);

/** The edits that the lab allows, clamped to their ranges; anything else is dropped. */
export function allowedEdits(spec: LabSpec, edits: readonly Edit[]): Edit[] {
  const out: Edit[] = [];
  for (const edit of edits) {
    const rule = spec.allowed_edits.find((a) => a.node === edit.node && a.param === edit.param);
    if (rule === undefined || !Number.isFinite(edit.value)) continue;
    out.push({ ...edit, value: Math.min(rule.max, Math.max(rule.min, edit.value)) });
  }
  return out;
}

/** The end of the case: the last target window, or 60 s after the last traffic step. */
export function endTimeOf(spec: LabSpec): number {
  const windows = spec.targets.map((t) => t.window.to_s);
  const steps = spec.traffic.schedule.map((s) => s.at_s + 60);
  return Math.max(60, ...windows, ...steps);
}

function paramsOf(
  spec: LabSpec,
  nodeId: string,
  edits: readonly Edit[],
): Record<string, ParamValue> {
  const node = spec.topology.nodes.find((n) => n.id === nodeId);
  const params: Record<string, ParamValue> = { ...(node?.params ?? {}) };
  for (const edit of edits) if (edit.node === nodeId) params[edit.param] = edit.value;
  return params;
}

const nan = Number.NaN;

/** The value of one target over its window (seconds for the engine, ms for latency metrics). */
export function evaluate(recorder: Recorder, target: Target): number {
  const { from_s: from, to_s: to } = target.window;
  if (target.node !== undefined) {
    if (target.metric === "cache_hit_ratio") return cacheHitRatio(recorder, target.node, from, to);
    const m = recorder.node(target.node).metrics(from, to);
    switch (target.metric) {
      case "utilization":
        return m.utilization;
      case "throughput_rps":
        return m.throughputRps;
      case "attempt_error_rate":
        return Number.isNaN(m.attemptErrorRate) ? 0 : m.attemptErrorRate;
      case "queue_length":
        return target.aggregate === "max" ? m.queueLengthMax : m.queueLengthMean;
      case "latency_ms":
        return (target.aggregate === "p99" ? m.latencyP99 : m.latencyP50) * 1000;
      default:
        return nan;
    }
  }
  const m = recorder.logical.metrics(from, to);
  switch (target.metric) {
    case "error_rate":
      return Number.isNaN(m.errorRate) ? 0 : m.errorRate;
    case "goodput_rps":
      return m.goodputRps;
    case "offered_rps":
      return m.offeredRps;
    case "latency_p50":
      return m.latencyP50 * 1000;
    case "latency_p95":
      return m.latencyP95 * 1000;
    case "latency_p99":
      return m.latencyP99 * 1000;
    default:
      return nan;
  }
}

function record(
  spec: LabSpec,
  network: Network,
  kernel: Kernel,
  seed: number,
  end: number,
): Recording {
  const recorder = network.recorder;
  const seconds = Math.floor(end);
  const nodes: Record<string, NodeSeries> = {};
  const cacheHit: Record<string, number[]> = {};
  for (const node of spec.topology.nodes) {
    if (node.type === "client") continue;
    const probe = recorder.node(node.id);
    const series: NodeSeries = { utilization: [], errorRate: [], queue: [] };
    for (let s = 0; s < seconds; s++) {
      const m = probe.metrics(s, s + 1);
      series.utilization.push(m.utilization);
      series.errorRate.push(m.attemptErrorRate);
      series.queue.push(m.queueLengthMean);
    }
    nodes[node.id] = series;
    if (node.type === "cache") {
      cacheHit[node.id] = Array.from({ length: seconds }, (_, s) =>
        cacheHitRatio(recorder, node.id, s, s + 1),
      );
    }
  }
  const logical = { offeredRps: [] as number[], errorRate: [] as number[], p95ms: [] as number[] };
  for (let s = 0; s < seconds; s++) {
    const m = recorder.logical.metrics(s, s + 1);
    logical.offeredRps.push(m.offeredRps);
    logical.errorRate.push(m.errorRate);
    logical.p95ms.push(m.latencyP95 * 1000);
  }
  const targets: Record<string, number> = {};
  for (const target of spec.targets) targets[target.id] = evaluate(recorder, target);
  const honesty: Record<string, string> = {};
  for (const node of spec.topology.nodes) honesty[node.type] = HONESTY[node.type] ?? "illustrative";
  return {
    seed,
    endTime: end,
    events: kernel.eventsProcessed,
    logHash: kernel.logHash,
    honesty,
    nodes,
    logical,
    cacheHit,
    targets,
  };
}

/** The model factory the engine's RunSession drives (PLAN 3.1): one Network per (spec, seed, edits). */
export const factory: ModelFactory<LabSpec, Edit, null, Recording> = (spec, seed, edits) => {
  const registry = new Registry();
  for (const module of MODULES) registry.register(module);
  const kernel = new Kernel();
  const end = endTimeOf(spec);
  const applied = allowedEdits(spec, edits);
  let network: Network;
  try {
    network = new Network(kernel, registry, seed, { traffic: spec.traffic });
    for (const node of spec.topology.nodes) {
      network.add(node.id, node.type, paramsOf(spec, node.id, applied));
    }
    for (const [from, to] of spec.topology.edges) network.connect(from, to);
  } catch (error) {
    const problems = (error as { problems?: readonly Problem[] }).problems;
    if (problems !== undefined) return { problems };
    throw error;
  }
  let closed = false;
  const model: RunModel<null, Recording> = {
    kernel,
    endTime: end,
    snapshot: () => null,
    result: () => {
      if (!closed) {
        network.recorder.close(end);
        closed = true;
      }
      return record(spec, network, kernel, seed, end);
    },
    leaks: () => network.leaks(),
  };
  return model;
};
