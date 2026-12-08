import { describe, expect, test } from "vitest";
import {
  call,
  hold,
  Kernel,
  Network,
  Pool,
  Registry,
  reply,
  spawn,
  type ComponentModule,
  type Outcome,
  type Process,
  type Request,
} from "@sdsim/engine";
import { apiServer } from "../src/index.ts";
import { answers, measure, missNode, relErr } from "./harness.ts";

// Behavior the model doc states that is not a queueing oracle.

const edgesAfter = { instances: 1, threads: 64, service_ms: 10 };

describe("until-answer and fan-out outcomes", () => {
  const run = (downstream: string, edgeNodes: string[], extra: ComponentModule[]) =>
    measure({
      lambda: 1,
      nodes: [
        { id: "a", type: "api-server", params: { ...edgesAfter, downstream } },
        ...edgeNodes.map((type, i) => ({ id: `e${i}`, type })),
      ],
      edges: edgeNodes.map((_, i) => ["a", `e${i}`] as [string, string]),
      target: "a",
      extra,
      customers: 300,
      warmup: 0,
      seeds: [1],
    });

  test("an api-server with no edges answers ok after its own work", () => {
    const m = measure({
      lambda: 1,
      nodes: [{ id: "a", type: "api-server", params: edgesAfter }],
      target: "a",
      customers: 300,
      warmup: 0,
      seeds: [1],
    });
    expect(m.outcomes).toEqual({ ok: 300 });
  });

  test("a downstream that refuses the work makes the api-server answer error, with no fallback", () => {
    const m = run("until-answer", ["refuses", "service"], [answers("refuses", "rejected")]);
    expect(m.outcomes).toEqual({ error: 300 });
    expect(m.arrivals["e1"]).toBe(0);
  });

  test("in a fan-out a miss counts as not ok", () => {
    const m = run("fan-out", ["always-miss", "service"], [missNode]);
    expect(m.outcomes).toEqual({ error: 300 });
    expect(m.arrivals["e1"]).toBe(300); // the other branch was still called
  });
});

describe("a bounded queue with LIFO, and long queues", () => {
  test("the discipline does not change who is turned away: M/M/1/5 blocking is the same for LIFO", () => {
    const share = (discipline: string): number => {
      const m = measure({
        lambda: 0.9,
        nodes: [
          { id: "s", type: "service", params: { service_ms: 1000, queue_limit: 4, discipline } },
        ],
        target: "s",
      });
      return (m.rejected["s"] as number) / (m.arrivals["s"] as number);
    };
    expect(relErr(share("lifo"), share("fifo"))).toBeLessThan(0.03);
  });

  test.each(["fifo", "lifo"])(
    "a %s queue far past 1024 waiters drains and leaves nothing held",
    (discipline) => {
      // lambda 5 into one server of rate 1: the line reaches several thousand before the arrivals stop
      const m = measure({
        lambda: 5,
        nodes: [{ id: "s", type: "service", params: { service_ms: 1000, discipline } }],
        target: "s",
        customers: 6000,
        warmup: 0,
        seeds: [1],
      });
      expect(m.outcomes).toEqual({ ok: 6000 });
      expect(m.leaks).toEqual([]);
      expect(m.probes.get("s")?.queueLength.max(0, Math.ceil(m.endTime) + 1)).toBeGreaterThan(3000);
    },
  );
});

describe("a stuck request is visible", () => {
  test("an api-server whose downstream never answers still holds its thread when the run drains", () => {
    const stuck: ComponentModule = {
      descriptor: { ...missNode.descriptor, id: "stuck" },
      create: (env) => {
        const pool = new Pool(env.kernel, 1);
        return function* () {
          yield pool.acquire();
          yield pool.acquire(); // never granted
          yield hold(1);
          yield reply("ok");
        };
      },
    };
    const m = measure({
      lambda: 1,
      nodes: [
        { id: "a", type: "api-server", params: { ...edgesAfter, threads: 4 } },
        { id: "d", type: "stuck" },
      ],
      edges: [["a", "d"]],
      target: "a",
      extra: [stuck],
      customers: 1,
      warmup: 0,
      seeds: [1],
    });
    expect(m.outcomes).toEqual({});
    expect(m.leaks).toEqual(["a/slots: busy 1, waiting 0"]);
  });
});

describe("determinism of the components", () => {
  test("golden hash: a small api-server and service run keeps its event log (change only with a CHANGELOG line)", () => {
    const m = measure({
      lambda: 2,
      nodes: [
        { id: "a", type: "api-server", params: { instances: 2, threads: 2, service_ms: 200 } },
        { id: "d", type: "service", params: { servers: 2, service_ms: 300, service_cv: 2 } },
      ],
      edges: [["a", "d"]],
      target: "a",
      customers: 2000,
      warmup: 0,
      seeds: [1],
    });
    expect(m.hashes).toEqual(["cba0506a"]);
  });
});

describe("the api-server offers a value back to the nodes that said miss (fill-back)", () => {
  interface Seen {
    id: number;
    key: number;
    fill: boolean | undefined;
  }
  const offered: Seen[] = [];
  const first: ComponentModule = {
    descriptor: { ...answers("first", "miss").descriptor, id: "first" },
    create: () =>
      function* (request) {
        offered.push({ id: request.id, key: request.key, fill: request.fill });
        yield reply("miss");
      },
  };

  /** One request into an api-server whose edges are `first` (always miss) and, if given, a source. */
  const asked = (request: Request, source: Outcome | undefined): Outcome | undefined => {
    offered.length = 0;
    const registry = new Registry();
    for (const m of [apiServer, first, answers("source", source ?? "ok")]) registry.register(m);
    const kernel = new Kernel();
    const network = new Network(kernel, registry, 1);
    const app = network.add("app", "api-server", { service_ms: 1 });
    network.add("first", "first");
    network.connect("app", "first");
    if (source !== undefined) {
      network.add("source", "source");
      network.connect("app", "source");
    }
    let outcome: Outcome | undefined;
    spawn(
      kernel,
      (function* (): Process {
        outcome = yield call(app, request);
      })(),
    );
    kernel.run();
    return outcome;
  };

  test("a read answered by a later edge is offered to the earlier miss", () => {
    expect(asked({ id: 7, key: 3 }, "ok")).toBe("ok");
    expect(offered).toEqual([
      { id: 7, key: 3, fill: undefined },
      { id: 7, key: 3, fill: true },
    ]);
  });

  test("not for a write, a failed read, or when nothing answered", () => {
    asked({ id: 1, key: 3, write: true }, "ok");
    expect(offered).toHaveLength(1);
    asked({ id: 2, key: 3 }, "error");
    expect(offered).toHaveLength(1);
    asked({ id: 3, key: 3 }, undefined);
    expect(offered).toHaveLength(1);
  });
});
