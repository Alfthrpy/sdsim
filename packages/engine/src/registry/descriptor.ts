import type { Behavior, Node } from "../process/commands.ts";
import type { RandomStream } from "../rng/streams.ts";
import type { Kernel } from "../kernel/kernel.ts";
import type { Recorder } from "../metrics/recorder.ts";
import type { Gate } from "../process/gate.ts";
import type { Pool, PoolOrder } from "../process/pool.ts";
import type { ResolvedTraffic } from "./traffic.ts";

/** Units a parameter or metric can have (mirrors `contract/descriptor.schema.json`). */
export type Unit = "fraction" | "ms" | "s" | "rps" | "count" | "percent" | "none";

/** Honesty label with the proof that goes with it (PLAN 9.3). `not-modeled` carries neither. */
export type Honesty =
  | {
      readonly label: "modeled";
      readonly evidence: readonly string[];
      readonly sources?: readonly string[];
    }
  | {
      readonly label: "illustrative";
      readonly assumption: string;
      readonly sources?: readonly string[];
    }
  | { readonly label: "not-modeled"; readonly sources?: readonly string[] };

interface ParameterBase {
  /** snake_case id used in lab specs. */
  readonly id: string;
  /** Key into `contract/i18n/id.yaml`; the engine holds no learner text. */
  readonly label_key: string;
  readonly unit: Unit;
}

export type Parameter =
  | (ParameterBase & {
      readonly kind: "number" | "integer";
      readonly min: number;
      readonly max: number;
      readonly default: number;
      readonly step?: number;
    })
  | (ParameterBase & {
      readonly kind: "enum";
      readonly values: readonly string[];
      readonly default: string;
    })
  | (ParameterBase & { readonly kind: "boolean"; readonly default: boolean });

export interface Metric {
  readonly id: string;
  readonly label_key: string;
  readonly unit: Unit;
  readonly aggregates: readonly ("mean" | "max" | "p99")[];
}

/** What a component says about itself; the catalog is generated from it (ADR 0003 #1). */
export interface ComponentDescriptor {
  readonly kind: "component";
  /** kebab-case type id used in lab specs. */
  readonly id: string;
  readonly label_key: string;
  readonly description_key?: string;
  readonly parameters: readonly Parameter[];
  readonly metrics: readonly Metric[];
  readonly honesty: Honesty;
}

export type ParamValue = number | string | boolean;

/** Parameter values after defaults were applied and every value was checked against the descriptor. */
export type ResolvedParams = Readonly<Record<string, ParamValue>>;

/** Everything a component gets when a node of its type is created. */
export interface NodeEnv {
  readonly id: string;
  readonly kernel: Kernel;
  /** The run's recorder: record through `recorder.node(id, slots)`, never compute a metric. */
  readonly recorder: Recorder;
  /** The run's workload (schedule, read share, key count and skew); read it, never change it. */
  readonly traffic: ResolvedTraffic;
  readonly params: ResolvedParams;
  /**
   * A pool owned by this node. Create pools only through this, so that `Network.leaks()` can report a slot
   * that was never released when a run drains.
   */
  pool(name: string, capacity: number, order?: PoolOrder): Pool;
  /**
   * A wait point owned by this node (single-flight, coalescing). Create gates only through this, so that
   * `Network.leaks()` can report processes still parked on one when a run drains.
   */
  gate(name: string): Gate;
  /**
   * The next nodes in edge order. The list is filled when edges are added, after creation: read it when a
   * request arrives, not while creating the behavior.
   */
  readonly downstream: readonly Node[];
  /**
   * The seeded stream for this node and purpose: the same object on every call with the same purpose
   * (so draws continue the sequence), independent of every other node and purpose.
   */
  rng(purpose: string): RandomStream;
}

/** A component: its descriptor and the factory of its behavior. */
export interface ComponentModule {
  readonly descriptor: ComponentDescriptor;
  create(env: NodeEnv): Behavior;
}
