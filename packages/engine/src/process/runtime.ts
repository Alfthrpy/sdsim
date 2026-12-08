import { SimInvariantError } from "../kernel/errors.ts";
import type { Kernel } from "../kernel/kernel.ts";
import type { Node, Outcome, Process, Request } from "./commands.ts";

/** Event-log record types written by the runtime (the type column of the log). */
export const LogType = {
  arrive: 1,
  replyOk: 2,
  replyError: 3,
  replyRejected: 4,
  handoffOk: 5,
  handoffError: 6,
  handoffRejected: 7,
  replyMiss: 8,
  handoffMiss: 9,
} as const;

const REPLY_TYPE: Record<Outcome, number> = {
  ok: LogType.replyOk,
  error: LogType.replyError,
  rejected: LogType.replyRejected,
  miss: LogType.replyMiss,
};
const HANDOFF_TYPE: Record<Outcome, number> = {
  ok: LogType.handoffOk,
  error: LogType.handoffError,
  rejected: LogType.handoffRejected,
  miss: LogType.handoffMiss,
};

// Ordering rule (docs/api.md): events at the same simulated time run in the order they were scheduled.
// A request arrives at its callee synchronously, inside the caller's step; the answer comes back as a
// separate event scheduled after anything the callee scheduled before replying. A pool slot handed to
// a waiter is also a scheduled event, so a same-instant arrival queues behind it.

/** Where a node's answer goes: one per request being served. */
interface Link {
  readonly node: Node;
  readonly request: Request;
  readonly deliver: (outcome: Outcome) => void;
  replied: boolean;
}

function answer(kernel: Kernel, link: Link | undefined, outcome: Outcome, moveType: number): void {
  if (link === undefined) {
    throw new SimInvariantError("reply or handoff outside a node's behavior: there is no sender");
  }
  if (link.replied) {
    throw new SimInvariantError(`node ${link.node.id} answered request ${link.request.id} twice`);
  }
  link.replied = true;
  kernel.log(moveType, link.node.index, link.request.id);
  link.deliver(outcome);
}

function drive(kernel: Kernel, process: Process, link: Link | undefined): void {
  const step = (first: Outcome): void => {
    let value = first;
    for (;;) {
      const next = process.next(value);
      if (next.done) {
        if (link !== undefined && !link.replied) {
          throw new SimInvariantError(
            `node ${link.node.id} finished request ${link.request.id} without replying`,
          );
        }
        return;
      }
      const command = next.value;
      value = "ok";
      switch (command.kind) {
        case "hold":
          kernel.schedule(command.delay, () => step("ok"));
          return;
        case "acquire":
          if (!command.grant(() => step("ok"))) return;
          break;
        case "call":
          // The answer comes back as its own event, so a reply never runs inside the callee's step.
          arrive(kernel, command.node, command.request, (outcome) =>
            kernel.schedule(0, () => step(outcome)),
          );
          return;
        case "callMany": {
          const { request, need } = command;
          // A snapshot: a node list that grows while a fan-out is in flight must not change its size.
          const nodes = [...command.nodes];
          if (nodes.length < 1 || !Number.isInteger(need) || need < 1 || need > nodes.length) {
            throw new SimInvariantError(
              `callMany needs 1 <= need <= nodes, got ${need} of ${nodes.length}`,
            );
          }
          let oks = 0;
          let done = 0;
          let resumed = false;
          let lastFailure: Outcome = "error";
          const onReply = (outcome: Outcome): void => {
            done++;
            if (outcome === "ok") oks++;
            else lastFailure = outcome;
            if (!resumed && (oks >= need || done === nodes.length)) {
              resumed = true;
              const result: Outcome = oks >= need ? "ok" : lastFailure;
              kernel.schedule(0, () => step(result));
            }
          };
          for (const target of nodes) arrive(kernel, target, request, onReply);
          return;
        }
        case "reply":
          answer(kernel, link, command.outcome, REPLY_TYPE[command.outcome]);
          if (!process.return().done) {
            throw new SimInvariantError("a behavior kept yielding after its reply");
          }
          return;
        case "handoff":
          answer(kernel, link, command.outcome, HANDOFF_TYPE[command.outcome]);
          break;
      }
    }
  };
  step("ok");
}

function arrive(
  kernel: Kernel,
  node: Node,
  request: Request,
  deliver: (outcome: Outcome) => void,
): void {
  kernel.log(LogType.arrive, node.index, request.id);
  drive(kernel, node.behavior(request), { node, request, deliver, replied: false });
}

/**
 * Start a process now (a client, a traffic source, a test). It runs until its first wait; it can `call`
 * nodes but has no sender, so it cannot `reply` or `handoff`.
 */
export function spawn(kernel: Kernel, process: Process): void {
  drive(kernel, process, undefined);
}
