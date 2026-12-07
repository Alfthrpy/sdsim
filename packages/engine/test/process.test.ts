import { describe, expect, test } from "vitest";
import {
  call,
  handoff,
  hold,
  Kernel,
  LogType,
  Pool,
  reply,
  SimInvariantError,
  spawn,
  Station,
  type Behavior,
  type Node,
  type Outcome,
  type Process,
  type Request,
} from "../src/index.ts";

const req = (id: number): Request => ({ id, key: 0 });

/** A node object built by hand, so these tests exercise the runtime without the registry. */
function node(index: number, behavior: Behavior, downstream: Node[] = []): Node {
  return { id: `n${index}`, index, type: "test", downstream, behavior };
}

describe("call, reply and the clock", () => {
  test("a call returns the outcome after the callee's work, at the right simulated time", () => {
    const k = new Kernel();
    const db = node(1, function* () {
      yield hold(3);
      yield reply("error");
    });
    const app = node(0, function* (r) {
      yield hold(1);
      const outcome: Outcome = yield call(db, r);
      yield hold(2);
      yield reply(outcome);
    });
    const seen: Array<[number, Outcome]> = [];
    spawn(
      k,
      (function* (): Process {
        const outcome: Outcome = yield call(app, req(7));
        seen.push([k.now, outcome]);
      })(),
    );
    k.run();
    expect(seen).toEqual([[6, "error"]]);
  });

  test("a held pool slot stays held while the node waits for its callee", () => {
    const k = new Kernel();
    const threads = new Pool(k, 1);
    const db = node(1, function* () {
      yield hold(3);
      yield reply("ok");
    });
    const app = node(0, function* (r) {
      yield threads.acquire();
      yield call(db, r);
      threads.release();
      yield reply("ok");
    });
    const done: number[] = [];
    for (const id of [1, 2, 3]) {
      spawn(
        k,
        (function* (): Process {
          yield call(app, req(id));
          done.push(k.now);
        })(),
      );
    }
    k.run();
    // One thread, 3 time units downstream each: the callers finish at 3, 6, 9 although the db is idle in between.
    expect(done).toEqual([3, 6, 9]);
    expect(threads.busy).toBe(0);
    expect(threads.waiting).toBe(0);
  });

  test("replies run as their own events, so a callee's step never contains the caller's", () => {
    const k = new Kernel();
    const order: string[] = [];
    const callee = node(1, function* () {
      order.push("callee replies");
      yield reply("ok");
      order.push("never: the generator was ended by the reply");
    });
    spawn(
      k,
      (function* (): Process {
        order.push("caller calls");
        yield call(callee, req(1));
        order.push("caller resumed");
      })(),
    );
    order.push("spawn returned");
    k.run();
    expect(order).toEqual(["caller calls", "callee replies", "spawn returned", "caller resumed"]);
  });
});

describe("handoff", () => {
  test("the sender is answered at once while the node keeps its slot for the rest of the work", () => {
    const k = new Kernel();
    const worker = new Pool(k, 1);
    const queueNode = node(0, function* () {
      yield worker.acquire();
      yield handoff("ok");
      yield hold(5);
      worker.release();
    });
    const answeredAt: number[] = [];
    for (const id of [1, 2]) {
      spawn(
        k,
        (function* (): Process {
          yield call(queueNode, req(id));
          answeredAt.push(k.now);
        })(),
      );
    }
    k.run();
    // The first sender is answered at 0; the second waits for the worker (busy until 5) and is answered at 5.
    expect(answeredAt).toEqual([0, 5]);
    expect(k.now).toBe(10);
    expect(worker.busy).toBe(0);
  });
});

describe("misuse is an invariant error, not silence", () => {
  const run = (behavior: Behavior): void => {
    const k = new Kernel();
    const n = node(0, behavior);
    spawn(
      k,
      (function* (): Process {
        yield call(n, req(1));
      })(),
    );
    k.run();
  };

  test("a node that ends without replying", () => {
    expect(() =>
      run(function* () {
        yield hold(1);
      }),
    ).toThrow(SimInvariantError);
  });

  test("a node that replies twice", () => {
    expect(() =>
      run(function* () {
        yield handoff("ok");
        yield reply("ok");
      }),
    ).toThrow(/twice/);
  });

  test("a behavior that keeps yielding after its reply", () => {
    expect(() =>
      run(function* () {
        try {
          yield reply("ok");
        } finally {
          yield hold(1);
        }
      }),
    ).toThrow(/after its reply/);
  });

  test("reply or handoff from a process that has no sender", () => {
    const k = new Kernel();
    expect(() =>
      spawn(
        k,
        (function* (): Process {
          yield reply("ok");
        })(),
      ),
    ).toThrow(SimInvariantError);
  });

  test("a pool released more often than it was acquired", () => {
    expect(() => new Pool(new Kernel(), 2).release()).toThrow(SimInvariantError);
  });
});

describe("pool order", () => {
  test("waiters resume in arrival order, and an arrival at the instant of a release queues behind them", () => {
    const k = new Kernel();
    const pool = new Pool(k, 1);
    const order: string[] = [];
    const user = (name: string, work: number): Process =>
      (function* (): Process {
        yield pool.acquire();
        order.push(name);
        yield hold(work);
        pool.release();
      })();
    spawn(k, user("a", 2)); // takes the slot at 0, releases at 2
    spawn(k, user("b", 1)); // waits
    spawn(k, user("c", 1)); // waits
    // d arrives at exactly t = 2, the instant a releases: it must not overtake b and c.
    k.schedule(2, () => spawn(k, user("d", 1)));
    k.run();
    expect(order).toEqual(["a", "b", "c", "d"]);
  });

  test("a released slot goes to the next waiter at the same simulated time", () => {
    const k = new Kernel();
    const pool = new Pool(k, 1);
    const grantedAt: number[] = [];
    for (let i = 0; i < 3; i++) {
      spawn(
        k,
        (function* (): Process {
          yield pool.acquire();
          grantedAt.push(k.now);
          yield hold(4);
          pool.release();
        })(),
      );
    }
    k.run();
    expect(grantedAt).toEqual([0, 4, 8]);
  });
});

describe("pool at scale", () => {
  test("2500 waiters are served in arrival order (the queue compaction path runs)", () => {
    const k = new Kernel();
    const pool = new Pool(k, 1);
    const served: number[] = [];
    for (let i = 0; i < 2500; i++) {
      spawn(
        k,
        (function* (): Process {
          yield pool.acquire();
          served.push(i);
          pool.release();
        })(),
      );
    }
    k.run();
    expect(served).toEqual(Array.from({ length: 2500 }, (_, i) => i));
    expect(pool.busy).toBe(0);
    expect(pool.waiting).toBe(0);
  });
});

describe("a slot that is never released is visible, not silent", () => {
  test("after a drained run the pool shows busy and waiting (the lab runtime checks this)", () => {
    const k = new Kernel();
    const pool = new Pool(k, 1);
    const leaky = node(0, function* () {
      yield pool.acquire();
      yield reply("ok"); // forgot pool.release()
    });
    const answered: number[] = [];
    for (const id of [1, 2]) {
      spawn(
        k,
        (function* (): Process {
          yield call(leaky, req(id));
          answered.push(id);
        })(),
      );
    }
    expect(k.run()).toBe("drained");
    expect(answered).toEqual([1]);
    expect([pool.busy, pool.waiting]).toEqual([1, 1]);
  });
});

describe("tie rule: events at the same time run in the order they were scheduled", () => {
  test("a callee's own scheduled work comes before the caller resumes, which is the reply event", () => {
    const k = new Kernel();
    const order: string[] = [];
    const pool = new Pool(k, 1);
    // The waiter w resumes (scheduled by release) before the caller's reply event (scheduled by reply).
    spawn(
      k,
      (function* (): Process {
        yield pool.acquire();
        order.push("w acquired");
        yield hold(0);
        pool.release();
      })(),
    );
    const callee = node(0, function* () {
      yield pool.acquire(); // queues behind the first process
      order.push("callee acquired");
      pool.release();
      yield reply("ok");
    });
    spawn(
      k,
      (function* (): Process {
        yield call(callee, req(1));
        order.push("caller resumed");
      })(),
    );
    k.run();
    expect(order).toEqual(["w acquired", "callee acquired", "caller resumed"]);
  });
});

describe("station", () => {
  test("serve takes a server for one service time and gives it back", () => {
    const k = new Kernel();
    const station = new Station(k, 2, () => 4);
    const done: number[] = [];
    for (let i = 0; i < 5; i++) {
      spawn(
        k,
        (function* (): Process {
          yield* station.serve();
          done.push(k.now);
        })(),
      );
    }
    k.run();
    expect(done).toEqual([4, 4, 8, 8, 12]);
    expect(station.pool.busy).toBe(0);
  });
});

const GOLDEN_TRACE = "8fa67511";

describe("event log", () => {
  const trace = (seedShift: number): string => {
    const k = new Kernel();
    const db = node(1, function* () {
      yield hold(1 + seedShift);
      yield reply("ok");
    });
    const app = node(0, function* (r) {
      yield call(db, r);
      yield handoff("ok");
      yield hold(1);
    });
    for (let i = 0; i < 4; i++) {
      spawn(
        k,
        (function* (): Process {
          yield call(app, req(i));
        })(),
      );
    }
    k.run();
    return k.logHash;
  };

  test("the same run gives the same hash, a different run a different one", () => {
    expect(trace(0)).toBe(trace(0));
    expect(trace(1)).not.toBe(trace(0));
  });

  test("each outcome of reply and handoff writes its own record type", () => {
    const k = new Kernel();
    const records: number[] = [];
    const original = k.log.bind(k);
    k.log = (type, nodeIndex, request) => {
      records.push(type);
      original(type, nodeIndex, request);
    };
    const outcomes: Outcome[] = ["ok", "error", "rejected"];
    const replier = node(0, function* (r) {
      yield reply(outcomes[r.id] as Outcome);
    });
    const handoffer = node(1, function* (r) {
      yield handoff(outcomes[r.id] as Outcome);
    });
    for (const target of [replier, handoffer]) {
      for (let id = 0; id < 3; id++) {
        spawn(
          k,
          (function* (): Process {
            yield call(target, req(id));
          })(),
        );
      }
    }
    k.run();
    expect(records.filter((t) => t !== LogType.arrive)).toEqual([
      LogType.replyOk,
      LogType.replyError,
      LogType.replyRejected,
      LogType.handoffOk,
      LogType.handoffError,
      LogType.handoffRejected,
    ]);
  });

  test("golden hash: a fixed scenario keeps the same event log (change it only with a CHANGELOG line)", () => {
    expect(trace(0)).toBe(GOLDEN_TRACE);
  });

  test("every arrival and answer is a record: 2 arrivals + 1 reply + 1 handoff per request", () => {
    const k = new Kernel();
    const records: number[] = [];
    const original = k.log.bind(k);
    k.log = (type, nodeIndex, request) => {
      records.push(type);
      original(type, nodeIndex, request);
    };
    const db = node(1, function* () {
      yield reply("rejected");
    });
    const app = node(0, function* (r) {
      yield call(db, r);
      yield handoff("error");
    });
    spawn(
      k,
      (function* (): Process {
        yield call(app, req(1));
      })(),
    );
    k.run();
    expect(records).toEqual([
      LogType.arrive,
      LogType.arrive,
      LogType.replyRejected,
      LogType.handoffError,
    ]);
  });
});
