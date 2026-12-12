import { Kernel, Network, Recorder, Registry, type RunRecord } from "@sdsim/engine";
import { apiServer, client, db } from "@sdsim/components";
import type { LabSpec } from "../content.ts";

import type { Edits, PlaySeries, RunResult, SeedResult } from "./types.ts";
import { BIN_S } from "./types.ts";
import { compare } from "./grade.ts";

export type { Edits, PlaySeries, RunResult, SeedResult, TargetValue } from "./types.ts";
export { BIN_S } from "./types.ts";
export { compare, labPassed, rulesHold, rulesPass } from "./grade.ts";

/**
 * How the lab's parameters reach the engine. The engine's db has no `cores`: a db with `pool` connections
 * serves that many queries at once, each for its read or write time. The lab spec's assumption is that every
 * query holds one core for its query time and the pool never limits, so the number of cores is the number of
 * queries served at once: `cores` becomes the db's slots (`pool`). The api-server serves instances x threads
 * requests at once in one line (an even split across instances is the engine's assumption).
 */
export function engineParams(
  spec: LabSpec,
  edits: Edits,
): Array<{ id: string; type: string; params: Record<string, number> }> {
  return spec.topology.nodes.map((node) => {
    const params: Record<string, number> = {};
    for (const [k, v] of Object.entries(node.params)) {
      if (typeof v === "number") params[k] = edits[`${node.id}.${k}`] ?? v;
    }
    if (node.type === "db" && params["cores"] !== undefined) {
      params["pool"] = params["cores"];
      delete params["cores"];
    }
    return { id: node.id, type: node.type, params };
  });
}

const registry = (): Registry => {
  const r = new Registry();
  r.register(client);
  r.register(apiServer);
  r.register(db);
  return r;
};

interface Ran {
  recorder: Recorder;
  end: number;
}

function runOnce(spec: LabSpec, edits: Edits, seed: number): Ran {
  const kernel = new Kernel();
  const recorder = new Recorder(1);
  const network = new Network(kernel, registry(), seed, { recorder, traffic: spec.traffic });
  for (const node of engineParams(spec, edits)) network.add(node.id, node.type, node.params);
  for (const [from, to] of spec.topology.edges) network.connect(from, to);
  const end = Math.max(...spec.targets.map((t) => t.window.to_s));
  kernel.run({ untilTime: end });
  recorder.close(end);
  return { recorder, end };
}

/**
 * The value of one target over its window: the same quantities the spec names, in the spec's units. A
 * metric and aggregate the web app does not wire throws, so a new spec fails loudly instead of grading the
 * wrong number.
 */
function measure(recorder: Recorder, target: LabSpec["targets"][number]): number {
  const { from_s: from, to_s: to } = target.window;
  const pair = `${target.metric}/${target.aggregate}`;
  if (target.node !== undefined) {
    const probe = recorder.node(target.node);
    const m = probe.metrics(from, to);
    switch (pair) {
      case "utilization/mean":
        return m.utilization;
      case "utilization/max":
        return probe.busy.max(from, to) / probe.slots;
      case "latency_ms/p99":
        return m.latencyP99 * 1000;
      case "latency_ms/mean":
        return probe.latency.mean(from, to) * 1000;
      case "queue_length/mean":
        return m.queueLengthMean;
      case "queue_length/max":
        return m.queueLengthMax;
    }
    throw new Error(`${pair} on a node is not wired in the web app`);
  }
  const m = recorder.logical.metrics(from, to);
  switch (pair) {
    case "latency_ms/p99":
      return m.latencyP99 * 1000;
    case "latency_ms/mean":
      return recorder.logical.latency.mean(from, to) * 1000;
    case "error_rate/mean":
      return Number.isNaN(m.errorRate) ? 0 : m.errorRate;
  }
  throw new Error(`${pair} is not wired in the web app`);
}

function grade(spec: LabSpec, recorder: Recorder, seed: number): SeedResult {
  const targets = spec.targets.map((t) => {
    const value = measure(recorder, t);
    return { id: t.id, value, pass: Number.isFinite(value) && compare(value, t.op, t.value) };
  });
  return { seed, targets, pass: targets.every((t) => t.pass) };
}

function playSeries(spec: LabSpec, recorder: Recorder, end: number): PlaySeries {
  const record: RunRecord = recorder.record();
  const counter = (owner: string, name: string): number[] =>
    (record.counters.find((c) => c.owner === owner && c.name === name)?.values ?? []).slice(0, end);
  const gauge = (owner: string, name: string): number[] =>
    (record.gauges.find((g) => g.owner === owner && g.name === name)?.mean ?? []).slice(0, end);
  const edges: Record<string, number[]> = {};
  for (const [from, to] of spec.topology.edges) {
    const own = counter(`${from}->${to}`, "calls");
    // Only clients record their edge; any other edge carries what arrived at its target.
    edges[`${from}->${to}`] = own.length > 0 ? own : counter(to, "arrivals");
  }
  const nodes: PlaySeries["nodes"] = {};
  for (const node of spec.topology.nodes) {
    if (node.type === "client") continue;
    nodes[node.id] = {
      slots: recorder.node(node.id).slots,
      busy: gauge(node.id, "busy"),
      queue: gauge(node.id, "queue_length"),
    };
  }
  const util: number[] = [];
  const p99: number[] = [];
  const error: number[] = [];
  const dbNode = spec.topology.nodes.find((n) => n.type === "db")?.id ?? "db";
  for (let from = 0; from < end; from += BIN_S) {
    const to = Math.min(end, from + BIN_S);
    const dbm = recorder.node(dbNode).metrics(from, to);
    const lm = recorder.logical.metrics(from, to);
    util.push(dbm.utilization);
    p99.push(Number.isFinite(lm.latencyP99) ? lm.latencyP99 * 1000 : 0);
    error.push(Number.isFinite(lm.errorRate) ? lm.errorRate : 0);
  }
  return {
    seconds: end,
    edges,
    nodes,
    ok: counter("logical", "goodput"),
    failed: counter("logical", "failed"),
    bins: { util, p99, error },
  };
}

/** Run the lab with these edits over the graded seeds; seed `seeds[0]` is also recorded for the replay. */
export function runLab(
  spec: LabSpec,
  edits: Edits,
  seeds: readonly number[],
  onSeed?: (done: number) => void,
): RunResult {
  let play: PlaySeries | undefined;
  const results: SeedResult[] = [];
  seeds.forEach((seed, i) => {
    const { recorder, end } = runOnce(spec, edits, seed);
    if (i === 0) play = playSeries(spec, recorder, end);
    results.push(grade(spec, recorder, seed));
    onSeed?.(i + 1);
  });
  return {
    edits,
    play: play as PlaySeries,
    seeds: results,
    passed: results.filter((r) => r.pass).length,
  };
}
