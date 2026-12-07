import type { Pool } from "./pool.ts";

/** How a node answered: success, a failure on its side, or a refusal to take the work. */
export type Outcome = "ok" | "error" | "rejected";

/** A unit of work moving through the topology. The key comes from the traffic's seeded key stream. */
export interface Request {
  readonly id: number;
  readonly key: number;
}

/** What a node does with a request: a generator that yields commands (ADR 0003 #2). */
export type Behavior = (request: Request) => Process;

/** A node as the runtime sees it: an id, a log index, the next nodes in edge order, a behavior. */
export interface Node {
  readonly id: string;
  /** Position in creation order; the node column of the event log. */
  readonly index: number;
  readonly type: string;
  readonly downstream: readonly Node[];
  readonly behavior: Behavior;
}

/**
 * What a process can ask for. `yield` evaluates to the outcome of a `call`; for every other command it
 * evaluates to "ok".
 */
export type Command =
  | { readonly kind: "hold"; readonly delay: number }
  | { readonly kind: "acquire"; readonly pool: Pool }
  | { readonly kind: "call"; readonly node: Node; readonly request: Request }
  | { readonly kind: "reply"; readonly outcome: Outcome }
  | { readonly kind: "handoff"; readonly outcome: Outcome };

export type Process = Generator<Command, void, Outcome>;

/** Wait for simulated time. */
export const hold = (delay: number): Command => ({ kind: "hold", delay });

/** Forward the request to `node` and wait for its answer; held pools stay held meanwhile. */
export const call = (node: Node, request: Request): Command => ({ kind: "call", node, request });

/** Answer the sender and end this node's work on the request. Release held pools first. */
export const reply = (outcome: Outcome): Command => ({ kind: "reply", outcome });

/** Answer the sender now and keep going; the sender does not wait for what follows. */
export const handoff = (outcome: Outcome): Command => ({ kind: "handoff", outcome });
