import type { Kernel } from "../kernel/kernel.ts";
import { Recorder } from "../metrics/recorder.ts";
import { Gate } from "../process/gate.ts";
import { Pool } from "../process/pool.ts";
import type { Behavior, Node } from "../process/commands.ts";
import { stream, type RandomStream } from "../rng/streams.ts";
import { resolveParams } from "./check.ts";
import type { Registry } from "./registry.ts";
import { RegistryError } from "./problems.ts";
import { NO_TRAFFIC, resolveTraffic, type ResolvedTraffic, type Traffic } from "./traffic.ts";

interface MutableNode {
  readonly id: string;
  readonly index: number;
  readonly type: string;
  readonly downstream: Node[];
  behavior: Behavior;
}

/**
 * The topology of one run: nodes created from registered components, and the edges between them.
 * An edge `a -> b` appends `b` to `a.downstream`; the order of edges is the order a node tries them.
 * Duplicate edges and cycles are not rejected here (RULES C13 forbids only a self-loop); a cycle in which
 * nodes call each other without any `hold` recurses until the stack overflows.
 */
export class Network {
  readonly #kernel: Kernel;
  readonly #registry: Registry;
  readonly #seed: number;
  readonly #nodes = new Map<string, MutableNode>();
  readonly #pools: Array<{ name: string; pool: Pool }> = [];
  readonly #gates: Array<{ name: string; gate: Gate }> = [];
  /** The run's recorder, shared by every node. */
  readonly recorder: Recorder;
  /** The run's workload, defaults filled in; every node sees it as `NodeEnv.traffic`. */
  readonly traffic: ResolvedTraffic;

  constructor(
    kernel: Kernel,
    registry: Registry,
    seed: number,
    options: { readonly recorder?: Recorder; readonly traffic?: Traffic } = {},
  ) {
    this.#kernel = kernel;
    this.#registry = registry;
    this.#seed = seed;
    this.recorder = options.recorder ?? new Recorder();
    this.traffic = options.traffic === undefined ? NO_TRAFFIC : resolveTraffic(options.traffic);
  }

  /**
   * One line per pool or gate, across all nodes, that still has a slot held or a waiter. Meaningful once a run has
   * drained (nothing can release them any more); the model's `leaks()` returns this.
   */
  leaks(): string[] {
    return [
      ...this.#pools
        .filter(({ pool }) => pool.busy > 0 || pool.waiting > 0)
        .map(({ name, pool }) => `${name}: busy ${pool.busy}, waiting ${pool.waiting}`),
      ...this.#gates
        .filter(({ gate }) => gate.waiting > 0)
        .map(({ name, gate }) => `${name}: parked ${gate.waiting}`),
    ];
  }

  /** Create a node of a registered type. Throws `RegistryError` for an unknown type, id or bad params. */
  add(id: string, type: string, params: Readonly<Record<string, unknown>> = {}): Node {
    if (typeof id !== "string" || id === "") {
      throw new RegistryError("node", [
        { rule: "C13", path: "id", message: "node id must be a non-empty string" },
      ]);
    }
    if (this.#nodes.has(id)) {
      throw new RegistryError(`node "${id}"`, [
        { rule: "C13", path: "id", message: "node id is already used" },
      ]);
    }
    const entry = this.#registry.get(type);
    if (entry === undefined) {
      throw new RegistryError(`node "${id}"`, [
        { rule: "C03", path: "type", message: `no component "${type}" is registered` },
      ]);
    }
    const resolved = resolveParams(entry.module.descriptor, params);
    if (!("values" in resolved)) throw new RegistryError(`node "${id}"`, resolved.problems);
    const node: MutableNode = {
      id,
      index: this.#nodes.size,
      type,
      downstream: [],
      behavior: () => {
        throw new Error("behavior used before the component created it");
      },
    };
    const streams = new Map<string, RandomStream>();
    node.behavior = entry.module.create({
      id,
      kernel: this.#kernel,
      recorder: this.recorder,
      traffic: this.traffic,
      pool: (name, capacity, order) => {
        const pool = new Pool(this.#kernel, capacity, order);
        this.#pools.push({ name: `${id}/${name}`, pool });
        return pool;
      },
      gate: (name) => {
        const gate = new Gate(this.#kernel);
        this.#gates.push({ name: `${id}/${name}`, gate });
        return gate;
      },
      params: resolved.values,
      downstream: node.downstream,
      rng: (purpose) => {
        let existing = streams.get(purpose);
        if (existing === undefined) {
          existing = stream(this.#seed, id, purpose);
          streams.set(purpose, existing);
        }
        return existing;
      },
    });
    this.#nodes.set(id, node);
    return node;
  }

  /** Add the edge `from -> to`. Throws `RegistryError` if either node is missing or `from` equals `to`. */
  connect(from: string, to: string): void {
    const source = this.#nodes.get(from);
    const target = this.#nodes.get(to);
    const problems = [];
    if (source === undefined)
      problems.push({ rule: "C13", path: "from", message: `no node "${from}"` });
    if (target === undefined)
      problems.push({ rule: "C13", path: "to", message: `no node "${to}"` });
    if (from === to)
      problems.push({ rule: "C13", path: "to", message: "an edge from a node to itself" });
    if (problems.length > 0 || source === undefined || target === undefined) {
      throw new RegistryError(`edge ${from} -> ${to}`, problems);
    }
    source.downstream.push(target);
  }

  node(id: string): Node | undefined {
    return this.#nodes.get(id);
  }

  /** Nodes in creation order. */
  get nodes(): readonly Node[] {
    return [...this.#nodes.values()];
  }
}
