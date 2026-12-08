/**
 * How a node answered: success, a failure on its side, a refusal to take the work, or `miss` (it does not have
 * the answer, so the caller may ask the next node: a cache miss). A miss is not a failure.
 */
export type Outcome = "ok" | "error" | "rejected" | "miss";

/** A unit of work moving through the topology. The key comes from the traffic's seeded key stream. */
export interface Request {
  readonly id: number;
  /** Key index from the traffic's Zipf stream: 0 is the most popular key. */
  readonly key: number;
  /** A write (default: a read). Drawn by the client from `traffic.read_share`. */
  readonly write?: boolean;
  /**
   * A fill-back: the caller found the value elsewhere after this node answered `miss`, and now offers it
   * here to be stored. Only a node that answered `miss` to the same request is sent one, so a node that
   * answers `miss` must handle it (the cache stores the key and answers `ok`). The fill carries the original
   * request id, so the event log shows a second arrival and answer for that id at that node.
   */
  readonly fill?: boolean;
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
  | { readonly kind: "acquire"; readonly grant: (resume: () => void) => boolean }
  | { readonly kind: "call"; readonly node: Node; readonly request: Request }
  | {
      readonly kind: "callMany";
      readonly nodes: readonly Node[];
      readonly request: Request;
      readonly need: number;
    }
  | { readonly kind: "reply"; readonly outcome: Outcome }
  | { readonly kind: "handoff"; readonly outcome: Outcome };

export type Process = Generator<Command, void, Outcome>;

/** Wait for simulated time. */
export const hold = (delay: number): Command => ({ kind: "hold", delay });

/** Forward the request to `node` and wait for its answer; held pools stay held meanwhile. */
export const call = (node: Node, request: Request): Command => ({ kind: "call", node, request });

/**
 * Call every node in `nodes` at once with the same request (a node may appear more than once) and wait
 * until `need` of them answered `ok`, or all answered. The value is `ok` if `need` did, else the last
 * failing outcome. Calls still running when the wait ends are not cancelled (MP 4.2: no cancel on timeout).
 */
export const callMany = (nodes: readonly Node[], request: Request, need: number): Command => ({
  kind: "callMany",
  nodes,
  request,
  need,
});

/** Answer the sender and end this node's work on the request. Release held pools first. */
export const reply = (outcome: Outcome): Command => ({ kind: "reply", outcome });

/** Answer the sender now and keep going; the sender does not wait for what follows. */
export const handoff = (outcome: Outcome): Command => ({ kind: "handoff", outcome });
