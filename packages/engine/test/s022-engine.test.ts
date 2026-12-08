import { describe, expect, test } from "vitest";
import {
  call,
  callMany,
  hold,
  Kernel,
  LogType,
  meanCvSampler,
  Network,
  Pool,
  Registry,
  reply,
  spawn,
  stream,
  type Behavior,
  type ComponentDescriptor,
  type Node,
  type Outcome,
  type Process,
  type Request,
} from "../src/index.ts";

const req = (id: number): Request => ({ id, key: 0 });
const node = (index: number, behavior: Behavior, downstream: Node[] = []): Node => ({
  id: `n${index}`,
  index,
  type: "test",
  downstream,
  behavior,
});
const answerAfter = (index: number, delay: number, outcome: Outcome): Node =>
  node(index, function* () {
    yield hold(delay);
    yield reply(outcome);
  });

describe("Pool order", () => {
  const order = (kind: "fifo" | "lifo"): number[] => {
    const k = new Kernel();
    const pool = new Pool(k, 1, kind);
    const served: number[] = [];
    for (let id = 0; id < 4; id++) {
      spawn(
        k,
        (function* (): Process {
          yield pool.acquire();
          served.push(id);
          yield hold(1);
          pool.release();
        })(),
      );
    }
    k.run();
    return served;
  };

  test("fifo serves in arrival order; lifo serves the most recent waiter first", () => {
    expect(order("fifo")).toEqual([0, 1, 2, 3]);
    expect(order("lifo")).toEqual([0, 3, 2, 1]);
  });

  test("an unknown order is refused", () => {
    expect(() => new Pool(new Kernel(), 1, "random" as never)).toThrow(RangeError);
  });
});

describe("callMany", () => {
  const run = (nodes: Node[], need: number): Array<[number, Outcome]> => {
    const k = new Kernel();
    const seen: Array<[number, Outcome]> = [];
    spawn(
      k,
      (function* (): Process {
        const outcome: Outcome = yield callMany(nodes, req(1), need);
        seen.push([k.now, outcome]);
      })(),
    );
    k.run();
    return seen;
  };

  test("need = all waits for the slowest; need = 1 returns at the fastest ok", () => {
    const nodes = [answerAfter(0, 1, "ok"), answerAfter(1, 3, "ok"), answerAfter(2, 2, "ok")];
    expect(run(nodes, 3)).toEqual([[3, "ok"]]);
    expect(run(nodes, 1)).toEqual([[1, "ok"]]);
    expect(run(nodes, 2)).toEqual([[2, "ok"]]);
  });

  test("a failure among the answers fails an all-of wait and is skipped by a quorum", () => {
    const nodes = [answerAfter(0, 1, "error"), answerAfter(1, 2, "ok"), answerAfter(2, 3, "ok")];
    expect(run(nodes, 3)).toEqual([[3, "error"]]);
    expect(run(nodes, 2)).toEqual([[3, "ok"]]);
  });

  test("the same node may be listed twice and is called twice", () => {
    let arrivals = 0;
    const target = node(0, function* () {
      arrivals++;
      yield hold(1);
      yield reply("ok");
    });
    expect(run([target, target], 2)).toEqual([[1, "ok"]]);
    expect(arrivals).toBe(2);
  });

  test("calls that are still running when the wait ends are not cancelled", () => {
    let finished = 0;
    const slow = node(1, function* () {
      yield hold(5);
      finished++;
      yield reply("ok");
    });
    expect(run([answerAfter(0, 1, "ok"), slow], 1)).toEqual([[1, "ok"]]);
    expect(finished).toBe(1);
  });

  test("a node list that grows while the fan-out is out does not change what it waits for", () => {
    const k = new Kernel();
    const nodes = [answerAfter(0, 1, "error")];
    const seen: Array<[number, Outcome]> = [];
    spawn(
      k,
      (function* (): Process {
        const outcome: Outcome = yield callMany(nodes, req(1), 1);
        seen.push([k.now, outcome]);
      })(),
    );
    k.schedule(0.5, () => nodes.push(answerAfter(1, 1, "ok"))); // an edge added mid-run
    k.run();
    expect(seen).toEqual([[1, "error"]]);
  });

  test("replies that come after the wait ended, failures included, resume nothing twice", () => {
    const nodes = [answerAfter(0, 1, "ok"), answerAfter(1, 2, "error"), answerAfter(2, 3, "ok")];
    expect(run(nodes, 1)).toEqual([[1, "ok"]]);
  });

  test("a bad need is an invariant error", () => {
    expect(() => run([answerAfter(0, 1, "ok")], 2)).toThrow(/need/);
    expect(() => run([answerAfter(0, 1, "ok")], 0)).toThrow(/need/);
    expect(() => run([], 1)).toThrow(/need/);
  });
});

describe("miss outcome", () => {
  test("a miss comes back to the caller as miss and writes its own log record", () => {
    const k = new Kernel();
    const types: number[] = [];
    const original = k.log.bind(k);
    k.log = (type, nodeIndex, request) => {
      types.push(type);
      original(type, nodeIndex, request);
    };
    const seen: Outcome[] = [];
    const cache = answerAfter(0, 0.1, "miss");
    spawn(
      k,
      (function* (): Process {
        seen.push(yield call(cache, req(1)));
      })(),
    );
    k.run();
    expect(seen).toEqual(["miss"]);
    expect(types).toContain(LogType.replyMiss);
  });
});

describe("meanCvSampler", () => {
  const moments = (mean: number, cv: number, n = 200_000): { mean: number; cv: number } => {
    const draw = meanCvSampler(mean, cv, stream(11, "x", "service"));
    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const x = draw();
      sum += x;
      sumSq += x * x;
    }
    const m = sum / n;
    return { mean: m, cv: Math.sqrt(sumSq / n - m * m) / m };
  };

  test.each([0.2, 0.4472135955, 0.5, 0.7, 1, 1.5, 2, 3])(
    "matches mean 0.2 and cv %f within 2%",
    (cv) => {
      const got = moments(0.2, cv);
      expect(Math.abs(got.mean - 0.2) / 0.2).toBeLessThan(0.02);
      expect(Math.abs(got.cv - cv) / cv).toBeLessThan(0.03);
    },
  );

  test("refuses nonsense", () => {
    const rng = stream(1, "x", "y");
    expect(() => meanCvSampler(0, 1, rng)).toThrow(RangeError);
    expect(() => meanCvSampler(1, 0, rng)).toThrow(RangeError);
    expect(() => meanCvSampler(1, 0.01, rng)).toThrow(RangeError);
  });

  test("the same seed gives the same draws", () => {
    const a = meanCvSampler(1, 2, stream(5, "x", "y"));
    const b = meanCvSampler(1, 2, stream(5, "x", "y"));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("NodeEnv.pool and Network.leaks", () => {
  const descriptor: ComponentDescriptor = {
    kind: "component",
    id: "holder",
    label_key: "component.holder",
    parameters: [],
    metrics: [
      { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean"] },
    ],
    honesty: { label: "illustrative", assumption: "A-M1" },
  };

  test("a pool made through the env is reported while it still holds a slot, with the node id", () => {
    const registry = new Registry();
    registry.register({
      descriptor,
      create: (env) => {
        const pool = env.pool("threads", 1);
        return function* () {
          yield pool.acquire();
          yield reply("ok"); // never released: a leak
        };
      },
    });
    const k = new Kernel();
    const network = new Network(k, registry, 1);
    const holder = network.add("h", "holder");
    expect(network.leaks()).toEqual([]);
    spawn(
      k,
      (function* (): Process {
        yield call(holder, req(1));
      })(),
    );
    k.run();
    expect(network.leaks()).toEqual(["h/threads: busy 1, waiting 0"]);
  });

  test("every node of a network shares one recorder", () => {
    const registry = new Registry();
    const seen: unknown[] = [];
    registry.register({
      descriptor,
      create: (env) => {
        seen.push(env.recorder);
        return function* () {
          yield reply("ok");
        };
      },
    });
    const network = new Network(new Kernel(), registry, 1);
    network.add("a", "holder");
    network.add("b", "holder");
    expect(seen[0]).toBe(seen[1]);
    expect(seen[0]).toBe(network.recorder);
  });
});
