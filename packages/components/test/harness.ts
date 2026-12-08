import {
  hold,
  Kernel,
  Network,
  Registry,
  reply,
  spawn,
  stream,
  call,
  type ComponentModule,
  type Outcome,
  type Process,
  type NodeProbe,
} from "@sdsim/engine";
import { apiServer, service } from "../src/index.ts";

export const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const CUSTOMERS = 30_000;
export const WARMUP = 3_000;

/** One node of the network under test: id, component type, parameters. */
export interface NodeSpec {
  id: string;
  type: string;
  params?: Record<string, number | string | boolean>;
}

export interface Scenario {
  lambda: number;
  nodes: NodeSpec[];
  /** Edges in call order. */
  edges?: Array<[string, string]>;
  /** The node the clients call. */
  target: string;
  /** Extra component types (test doubles). */
  extra?: ComponentModule[];
  customers?: number;
  warmup?: number;
  seeds?: number[];
}

export interface Measured {
  /** Pooled mean time in system after the warm-up, and the mean of each seed. */
  mean: number;
  perSeed: number[];
  p99: number;
  /** Outcomes of every client call (warm-up included), by name. */
  outcomes: Record<string, number>;
  hashes: string[];
  /** The probes of the last seed, after `Recorder.close`, and its leaks. */
  probes: Map<string, NodeProbe>;
  leaks: string[];
  endTime: number;
  /** Arrivals counted at each node, summed over seeds. */
  arrivals: Record<string, number>;
  rejected: Record<string, number>;
}

/** A test double that answers `miss` after a fixed delay (a cache that never has the key). */
export const missNode: ComponentModule = {
  descriptor: {
    kind: "component",
    id: "always-miss",
    label_key: "component.cache",
    parameters: [],
    metrics: [
      { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean"] },
    ],
    honesty: { label: "illustrative", assumption: "A-T1" },
  },
  create: () =>
    function* () {
      yield hold(0.2);
      yield reply("miss");
    },
};

/** A test double that answers with a fixed outcome at once. */
export const answers = (id: string, outcome: Outcome): ComponentModule => ({
  descriptor: { ...missNode.descriptor, id },
  create: () =>
    function* () {
      yield reply(outcome);
    },
});

/** Open-loop Poisson clients call `target`; every client call is timed from arrival to answer. */
export function measure(scenario: Scenario): Measured {
  const registry = new Registry();
  registry.register(service);
  registry.register(apiServer);
  for (const module of scenario.extra ?? []) registry.register(module);
  const customers = scenario.customers ?? CUSTOMERS;
  const warmup = scenario.warmup ?? WARMUP;
  const all: number[] = [];
  const perSeed: number[] = [];
  const hashes: string[] = [];
  const outcomes: Record<string, number> = {};
  const arrivals: Record<string, number> = {};
  const rejected: Record<string, number> = {};
  let probes = new Map<string, NodeProbe>();
  let leaks: string[] = [];
  let endTime = 0;
  for (const seed of scenario.seeds ?? SEEDS) {
    const kernel = new Kernel();
    const network = new Network(kernel, registry, seed);
    for (const spec of scenario.nodes) network.add(spec.id, spec.type, spec.params);
    for (const [from, to] of scenario.edges ?? []) network.connect(from, to);
    const target = network.node(scenario.target);
    if (target === undefined) throw new Error(`no node ${scenario.target}`);
    const source = stream(seed, "client", "arrivals");
    let sum = 0;
    let counted = 0;
    spawn(
      kernel,
      (function* (): Process {
        for (let id = 0; id < customers; id++) {
          yield hold(source.exponential(scenario.lambda));
          const index = id;
          spawn(
            kernel,
            (function* (): Process {
              const born = kernel.now;
              const outcome: Outcome = yield call(target, { id: index, key: 0 });
              outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
              if (index >= warmup) {
                all.push(kernel.now - born);
                sum += kernel.now - born;
                counted++;
              }
            })(),
          );
        }
      })(),
    );
    kernel.run();
    network.recorder.close(kernel.now);
    perSeed.push(counted === 0 ? Number.NaN : sum / counted);
    hashes.push(kernel.logHash);
    probes = new Map(
      scenario.nodes.map((spec) => [spec.id, network.recorder.node(spec.id)] as const),
    );
    for (const [id, probe] of probes) {
      arrivals[id] = (arrivals[id] ?? 0) + probe.arrivals.sum(0, Math.ceil(kernel.now) + 1);
      rejected[id] = (rejected[id] ?? 0) + probe.rejected.sum(0, Math.ceil(kernel.now) + 1);
    }
    leaks = network.leaks();
    endTime = kernel.now;
  }
  const sorted = Float64Array.from(all).sort();
  return {
    mean: all.length === 0 ? Number.NaN : all.reduce((x, y) => x + y, 0) / all.length,
    perSeed,
    p99:
      sorted.length === 0 ? Number.NaN : (sorted[Math.floor(0.99 * (sorted.length - 1))] as number),
    outcomes,
    hashes,
    probes,
    leaks,
    endTime,
    arrivals,
    rejected,
  };
}

export const relErr = (got: number, want: number): number => Math.abs(got - want) / want;

/** Erlang C: probability that an arrival waits in M/M/c with offered load a = lambda / mu. */
export function erlangC(c: number, a: number): number {
  let term = 1;
  let sum = 1;
  for (let k = 1; k < c; k++) {
    term *= a / k;
    sum += term;
  }
  const last = (term * a) / c / (1 - a / c);
  return last / (sum + last);
}

/** Erlang B: blocking probability of M/M/c/c with offered load a. */
export function erlangB(c: number, a: number): number {
  let b = 1;
  for (let k = 1; k <= c; k++) b = (a * b) / (k + a * b);
  return b;
}
