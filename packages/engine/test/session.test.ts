import { describe, expect, test } from "vitest";
import {
  call,
  DEFAULT_EVENT_BUDGET,
  DEFAULT_SLICE_EVENTS,
  hold,
  Kernel,
  Pool,
  reply,
  RunSession,
  SimInvariantError,
  spawn,
  stream,
  type FromEngine,
  type ModelFactory,
  type Node,
  type Process,
  type RunModel,
} from "../src/index.ts";

interface Spec {
  lambda: number;
  mu: number;
  customers: number;
  endTime: number;
  leak?: boolean;
}
interface Edit {
  mu: number;
}
interface Snap {
  t: number;
  inSystem: number;
}
interface Res {
  meanSojourn: number;
  served: number;
}

/** A single-server queue as a model: what the lab runtime will do with real components. */
const factory: ModelFactory<Spec, Edit, Snap, Res> = (spec, seed, edits) => {
  const mu = edits.reduce((m, e) => e.mu, spec.mu);
  if (!(mu > 0))
    return { problems: [{ rule: "C04", path: "edits.mu", message: "mu must be above 0" }] };
  const kernel = new Kernel();
  const server = new Pool(kernel, 1);
  const work = stream(seed, "server", "service");
  const arrivals = stream(seed, "client", "arrivals");
  const front: Node = {
    id: "server",
    index: 0,
    type: "test",
    downstream: [],
    *behavior(): Process {
      yield server.acquire();
      yield hold(work.exponential(mu));
      if (!spec.leak) server.release();
      yield reply("ok");
    },
  };
  let inSystem = 0;
  let served = 0;
  let total = 0;
  spawn(
    kernel,
    (function* (): Process {
      for (let id = 0; id < spec.customers; id++) {
        yield hold(arrivals.exponential(spec.lambda));
        spawn(
          kernel,
          (function* (): Process {
            const born = kernel.now;
            inSystem++;
            yield call(front, { id, key: 0 });
            inSystem--;
            served++;
            total += kernel.now - born;
          })(),
        );
      }
    })(),
  );
  const model: RunModel<Snap, Res> = {
    kernel,
    endTime: spec.endTime,
    snapshot: () => ({ t: kernel.now, inSystem }),
    result: () => ({ meanSojourn: total / Math.max(served, 1), served }),
    leaks: () =>
      server.busy + server.waiting > 0
        ? [`server: busy ${server.busy}, waiting ${server.waiting}`]
        : [],
  };
  return model;
};

const spec: Spec = { lambda: 0.5, mu: 1, customers: 2000, endTime: 1e9 };

function make(options?: { eventBudget?: number; sliceEvents?: number }) {
  const out: FromEngine<Snap, Res>[] = [];
  const session = new RunSession(factory, (m) => out.push(m), options);
  return { out, session, types: () => out.map((m) => m.type) };
}

function resultOf(
  out: FromEngine<Snap, Res>[],
): Extract<FromEngine<Snap, Res>, { type: "result" }> {
  const found = out.filter((m) => m.type === "result");
  expect(found).toHaveLength(1);
  return found[0] as Extract<FromEngine<Snap, Res>, { type: "result" }>;
}

describe("run to the end", () => {
  test("init answers ready with the state at time 0, run answers progress then one result", () => {
    const { out, session, types } = make({ sliceEvents: 1000 });
    session.handle({ type: "init", spec, seed: 1 });
    expect(out[0]).toEqual({ type: "ready", snapshot: { t: 0, inSystem: 0 } });
    session.runToEnd("skip");
    expect(types()[0]).toBe("ready");
    expect(
      types()
        .slice(1, -1)
        .every((t) => t === "progress"),
    ).toBe(true);
    expect(types().filter((t) => t === "progress").length).toBeGreaterThan(3);
    const result = resultOf(out);
    expect(result).toMatchObject({ mode: "skip", status: "done" });
    expect(result.result?.served).toBe(2000);
    expect(session.running).toBe(false);
  });

  test("the same seed gives the same hash and result in two sessions and when run again in one", () => {
    const a = make();
    const b = make();
    a.session.handle({ type: "init", spec, seed: 7 });
    b.session.handle({ type: "init", spec, seed: 7 });
    a.session.runToEnd("skip");
    b.session.runToEnd("grade");
    a.session.runToEnd("skip"); // replays from time 0
    const [first, again] = a.out.filter((m) => m.type === "result");
    const [other] = b.out.filter((m) => m.type === "result");
    expect(again).toEqual(first);
    expect((other as { logHash: string }).logHash).toBe((first as { logHash: string }).logHash);
    expect((other as { result: Res }).result).toEqual((first as { result: Res }).result);
    const c = make();
    c.session.handle({ type: "init", spec, seed: 8 });
    c.session.runToEnd("skip");
    expect(resultOf(c.out).logHash).not.toBe((first as { logHash: string }).logHash);
  });

  test("slice size does not change the run", () => {
    const hashes = [50, 100_000].map((sliceEvents) => {
      const { out, session } = make({ sliceEvents });
      session.handle({ type: "init", spec, seed: 3 });
      session.runToEnd("skip");
      return resultOf(out).logHash;
    });
    expect(hashes[0]).toBe(hashes[1]);
  });

  test("a time limit ends the run at endTime with status done", () => {
    const { out, session } = make();
    session.handle({ type: "init", spec: { ...spec, endTime: 100 }, seed: 1 });
    session.runToEnd("skip");
    const result = resultOf(out);
    expect(result.status).toBe("done");
    expect(result.t).toBe(100);
    expect(result.result?.served).toBeLessThan(2000);
  });
});

describe("play posts snapshots, skip and grade do not", () => {
  test("one snapshot per slice in play", () => {
    const play = make({ sliceEvents: 500 });
    play.session.handle({ type: "init", spec, seed: 1 });
    play.session.runToEnd("play");
    const snaps = play.out.filter((m) => m.type === "snapshot");
    const progress = play.out.filter((m) => m.type === "progress");
    expect(snaps.length).toBe(progress.length);
    expect(snaps.length).toBeGreaterThan(3);
    const times = snaps.map((m) => (m as { t: number }).t);
    expect(times).toEqual([...times].sort((x, y) => x - y));
    for (const mode of ["skip", "grade"] as const) {
      const other = make({ sliceEvents: 500 });
      other.session.handle({ type: "init", spec, seed: 1 });
      other.session.runToEnd(mode);
      expect(other.out.some((m) => m.type === "snapshot")).toBe(false);
      expect(resultOf(other.out).logHash).toBe(resultOf(play.out).logHash);
    }
  });
});

describe("event budget", () => {
  const total = (() => {
    const { out, session } = make();
    session.handle({ type: "init", spec, seed: 1 });
    session.runToEnd("skip");
    return resultOf(out).events;
  })();

  test("a run that needs more events than the budget stops with budget_exceeded and no result", () => {
    const { out, session } = make({ eventBudget: 1000, sliceEvents: 300 });
    session.handle({ type: "init", spec, seed: 1 });
    session.runToEnd("grade");
    const result = resultOf(out);
    expect(result.status).toBe("budget_exceeded");
    expect(result.events).toBe(1000);
    expect(result.result).toBeUndefined();
  });

  test("a budget equal to the events the run needs is enough; one less is not", () => {
    const exact = make({ eventBudget: total });
    exact.session.handle({ type: "init", spec, seed: 1 });
    exact.session.runToEnd("skip");
    expect(resultOf(exact.out)).toMatchObject({ status: "done", events: total });
    const less = make({ eventBudget: total - 1 });
    less.session.handle({ type: "init", spec, seed: 1 });
    less.session.runToEnd("skip");
    expect(resultOf(less.out)).toMatchObject({ status: "budget_exceeded", events: total - 1 });
  });

  test("a slice that ends exactly at the budget is still done; one event short is budget_exceeded", () => {
    const exact = make({ eventBudget: total, sliceEvents: total }); // the budget is the slice
    exact.session.handle({ type: "init", spec, seed: 1 });
    exact.session.runToEnd("skip");
    expect(resultOf(exact.out)).toMatchObject({ status: "done", events: total });
    const short = make({ eventBudget: total - 1, sliceEvents: 97 });
    short.session.handle({ type: "init", spec, seed: 1 });
    short.session.runToEnd("skip");
    expect(resultOf(short.out)).toMatchObject({ status: "budget_exceeded", events: total - 1 });
  });

  test("a kernel that already ran past the budget is budget_exceeded, not a crash", () => {
    const preRun: ModelFactory<Spec, Edit, Snap, Res> = (s, seed, edits) => {
      const model = factory(s, seed, edits) as RunModel<Snap, Res>;
      for (let i = 0; i < 20; i++) model.kernel.schedule(0, () => {});
      model.kernel.run({ maxEvents: 15 });
      return model;
    };
    const out: FromEngine<Snap, Res>[] = [];
    const session = new RunSession(preRun, (m) => out.push(m), { eventBudget: 10 });
    session.handle({ type: "init", spec, seed: 1 });
    session.runToEnd("skip");
    expect(resultOf(out).status).toBe("budget_exceeded");
  });

  test("the defaults are 5 million events and 50 000 per slice", () => {
    expect(DEFAULT_EVENT_BUDGET).toBe(5_000_000);
    expect(DEFAULT_SLICE_EVENTS).toBe(50_000);
  });

  test("options are checked", () => {
    expect(() => new RunSession(factory, () => {}, { eventBudget: 0 })).toThrow(RangeError);
    expect(() => new RunSession(factory, () => {}, { sliceEvents: 1.5 })).toThrow(RangeError);
  });
});

describe("edits", () => {
  test("an edit rebuilds from time 0 and equals a fresh session given the same edits", () => {
    const edited = make();
    edited.session.handle({ type: "init", spec, seed: 5 });
    edited.session.runToEnd("skip");
    edited.session.handle({ type: "edit", changes: [{ mu: 2 }] });
    expect(edited.out.filter((m) => m.type === "ready")).toHaveLength(2);
    edited.session.runToEnd("skip");
    const results = edited.out.filter((m) => m.type === "result");
    const fresh = make();
    fresh.session.handle({ type: "init", spec: { ...spec, mu: 2 }, seed: 5 });
    fresh.session.runToEnd("skip");
    expect((results[1] as { logHash: string }).logHash).toBe(resultOf(fresh.out).logHash);
    expect((results[1] as { logHash: string }).logHash).not.toBe(
      (results[0] as { logHash: string }).logHash,
    );
  });

  test("a rejected edit is a spec error and changes nothing", () => {
    const { out, session } = make();
    session.handle({ type: "init", spec, seed: 5 });
    session.handle({ type: "edit", changes: [{ mu: 2 }] });
    session.handle({ type: "edit", changes: [{ mu: -1 }] });
    expect(out.at(-1)).toEqual({
      type: "error",
      kind: "spec",
      problems: [{ rule: "C04", path: "edits.mu", message: "mu must be above 0" }],
    });
    session.runToEnd("skip");
    const reference = make();
    reference.session.handle({ type: "init", spec: { ...spec, mu: 2 }, seed: 5 });
    reference.session.runToEnd("skip");
    expect(resultOf(out).logHash).toBe(resultOf(reference.out).logHash);
  });

  test("a spec the factory rejects at init is a spec error, and run then answers with a state error", () => {
    const { out, session } = make();
    session.handle({ type: "init", spec: { ...spec, mu: 0 }, seed: 1 });
    expect(out[0]).toMatchObject({ type: "error", kind: "spec" });
    session.handle({ type: "run", mode: "skip" });
    expect(out.at(-1)).toMatchObject({ type: "error", kind: "spec" });
  });
});

describe("cancel and state errors", () => {
  test("cancel stops a run, answers cancelled, and the next run is the full run", () => {
    const { out, session } = make({ sliceEvents: 200 });
    session.handle({ type: "init", spec, seed: 2 });
    session.handle({ type: "run", mode: "skip" });
    expect(session.step()).toBe(true);
    session.handle({ type: "cancel" });
    expect(out.at(-1)).toEqual({ type: "cancelled" });
    expect(session.running).toBe(false);
    expect(session.step()).toBe(false);
    session.runToEnd("skip");
    const reference = make();
    reference.session.handle({ type: "init", spec, seed: 2 });
    reference.session.runToEnd("skip");
    expect(resultOf(out).logHash).toBe(resultOf(reference.out).logHash);
  });

  test("messages at the wrong time get a state error, never silence", () => {
    const { out, session } = make({ sliceEvents: 200 });
    session.handle({ type: "run", mode: "skip" });
    session.handle({ type: "edit", changes: [] });
    expect(out.map((m) => (m as { kind?: string }).kind)).toEqual(["state", "state"]);
    session.handle({ type: "init", spec, seed: 1 });
    session.handle({ type: "run", mode: "skip" });
    session.handle({ type: "run", mode: "skip" });
    session.handle({ type: "edit", changes: [{ mu: 3 }] });
    expect(out.slice(-2).map((m) => (m as { kind?: string }).kind)).toEqual(["state", "state"]);
    session.handle({ type: "bogus" } as never);
    expect(out.at(-1)).toMatchObject({ type: "error", kind: "state" });
    expect(session.running).toBe(true); // the run in progress was not disturbed
  });
});

describe("malformed and misplaced messages", () => {
  test("a message that is not a message, an edit without a list, a run without a mode", () => {
    const { out, session } = make();
    session.handle(null as never);
    session.handle("run" as never);
    session.handle({ type: 3 } as never);
    session.handle({ type: "init", spec, seed: 1 });
    session.handle({ type: "edit" } as never);
    session.handle({ type: "run", mode: "bogus" } as never);
    session.handle({ type: "run" } as never);
    expect(out.map((m) => m.type)).toEqual([
      "error",
      "error",
      "error",
      "ready",
      "error",
      "error",
      "error",
    ]);
    expect(
      out.filter((m) => m.type === "error").every((m) => (m as { kind: string }).kind === "state"),
    ).toBe(true);
    expect(session.running).toBe(false);
  });

  test("init during a run answers the abandoned run with cancelled, then starts over", () => {
    const { out, session } = make({ sliceEvents: 200 });
    session.handle({ type: "init", spec, seed: 1 });
    session.handle({ type: "run", mode: "skip" });
    session.step();
    session.handle({ type: "init", spec, seed: 2 });
    expect(out.slice(-2).map((m) => m.type)).toEqual(["cancelled", "ready"]);
    expect(session.running).toBe(false);
  });

  test("cancel with nothing running is answered with cancelled; cancel during play stops the snapshots", () => {
    const { out, session } = make({ sliceEvents: 200 });
    session.handle({ type: "cancel" });
    expect(out).toEqual([{ type: "cancelled" }]);
    session.handle({ type: "init", spec, seed: 1 });
    session.handle({ type: "run", mode: "play" });
    session.step();
    session.step();
    const snapshots = out.filter((m) => m.type === "snapshot").length;
    session.handle({ type: "cancel" });
    expect(session.step()).toBe(false);
    expect(out.filter((m) => m.type === "snapshot")).toHaveLength(snapshots);
  });

  test("a factory that throws during an edit keeps the previous model", () => {
    let calls = 0;
    const flaky: ModelFactory<Spec, Edit, Snap, Res> = (s, seed, edits) => {
      if (++calls === 2) throw new Error("factory hiccup");
      return factory(s, seed, edits);
    };
    const out: FromEngine<Snap, Res>[] = [];
    const session = new RunSession(flaky, (m) => out.push(m));
    session.handle({ type: "init", spec, seed: 1 });
    session.handle({ type: "edit", changes: [{ mu: 2 }] });
    expect(out.at(-1)).toEqual({ type: "error", kind: "failed", message: "factory hiccup" });
    session.runToEnd("skip");
    expect(resultOf(out).status).toBe("done");
  });
});

describe("transport", () => {
  test("every message survives structuredClone, as postMessage requires", () => {
    const { out, session } = make({ sliceEvents: 400 });
    session.handle({ type: "init", spec, seed: 1 });
    session.runToEnd("play");
    session.handle({ type: "edit", changes: [{ mu: -1 }] });
    session.handle({ type: "cancel" });
    for (const message of out) expect(structuredClone(message)).toEqual(message);
    expect(out.map((m) => m.type)).toContain("snapshot");
    expect(out.map((m) => m.type)).toContain("error");
  });
});

describe("failures are reported, not thrown", () => {
  test("a run that drains with a slot never released is an error naming the pool", () => {
    const { out, session } = make();
    session.handle({ type: "init", spec: { ...spec, customers: 5, leak: true }, seed: 1 });
    session.runToEnd("skip");
    const error = out.at(-1) as { type: string; kind: string; message: string };
    expect(error).toMatchObject({ type: "error", kind: "failed" });
    expect(error.message).toMatch(/stuck work: server: busy 1, waiting/);
  });

  test("a leak is not looked for when the run ends by its time limit", () => {
    const { out, session } = make();
    session.handle({ type: "init", spec: { ...spec, endTime: 50, leak: true }, seed: 1 });
    session.runToEnd("skip");
    expect(resultOf(out).status).toBe("done");
  });

  test("an invariant error inside the run and an exception in the factory both become an error message", () => {
    const boom: ModelFactory<Spec, Edit, Snap, Res> = (s, seed, edits) => {
      const model = factory(s, seed, edits) as RunModel<Snap, Res>;
      model.kernel.schedule(1, () => {
        throw new SimInvariantError("broken component");
      });
      return model;
    };
    const out: FromEngine<Snap, Res>[] = [];
    const session = new RunSession(boom, (m) => out.push(m));
    session.handle({ type: "init", spec, seed: 1 });
    session.runToEnd("skip");
    expect(out.at(-1)).toEqual({ type: "error", kind: "failed", message: "broken component" });
    expect(session.running).toBe(false);

    const throwing: ModelFactory<Spec, Edit, Snap, Res> = () => {
      throw new Error("factory bug");
    };
    const out2: FromEngine<Snap, Res>[] = [];
    new RunSession(throwing, (m) => out2.push(m)).handle({ type: "init", spec, seed: 1 });
    expect(out2).toEqual([{ type: "error", kind: "failed", message: "factory bug" }]);
  });
});
