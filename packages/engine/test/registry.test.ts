import { describe, expect, test } from "vitest";
import {
  checkDescriptor,
  Kernel,
  Network,
  Registry,
  RegistryError,
  reply,
  resolveParams,
  type ComponentDescriptor,
  type ComponentModule,
  type Node,
} from "../src/index.ts";

const descriptor = (over: Partial<ComponentDescriptor> = {}): ComponentDescriptor => ({
  kind: "component",
  id: "service",
  label_key: "component.service",
  parameters: [
    {
      id: "servers",
      label_key: "param.servers",
      kind: "integer",
      unit: "count",
      min: 1,
      max: 64,
      default: 4,
    },
    {
      id: "mu",
      label_key: "param.mu",
      kind: "number",
      unit: "rps",
      min: 0.5,
      max: 100,
      default: 10,
    },
    {
      id: "mode",
      label_key: "param.mode",
      kind: "enum",
      unit: "none",
      values: ["fifo", "lifo"],
      default: "fifo",
    },
    { id: "warm", label_key: "param.warm", kind: "boolean", unit: "none", default: false },
  ],
  metrics: [
    { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean", "p99"] },
  ],
  honesty: { label: "modeled", evidence: ["V1.mm1.rho08"] },
  ...over,
});

const module = (d: ComponentDescriptor = descriptor()): ComponentModule => ({
  descriptor: d,
  create: () =>
    function* () {
      yield reply("ok");
    },
});

describe("checkDescriptor", () => {
  test("a consistent descriptor has no problems", () => {
    expect(checkDescriptor(descriptor())).toEqual([]);
  });

  test("reports every inconsistency the JSON Schema cannot see", () => {
    const bad = descriptor({
      id: "Bad_Id",
      parameters: [
        { id: "a", label_key: "param.a", kind: "number", unit: "none", min: 5, max: 1, default: 3 },
        {
          id: "a",
          label_key: "param.a",
          kind: "integer",
          unit: "count",
          min: 1,
          max: 4,
          default: 9,
        },
        { id: "m", label_key: "param.m", kind: "enum", unit: "none", values: ["x"], default: "y" },
        {
          id: "Z",
          label_key: "param.z",
          kind: "integer",
          unit: "count",
          min: 1,
          max: 4,
          default: 1.5,
        },
      ],
      metrics: [
        { id: "x", label_key: "metric.x", unit: "ms", aggregates: ["mean"] },
        { id: "x", label_key: "metric.x", unit: "ms", aggregates: ["mean"] },
      ],
    });
    const problems = checkDescriptor(bad).map((p) => `${p.rule} ${p.path}`);
    expect(problems).toEqual([
      "D01 id",
      "D02 parameters[0]",
      "D04 parameters[1].id",
      "D03 parameters[1].default",
      "D03 parameters[2].default",
      "D01 parameters[3].id",
      "D03 parameters[3].default",
      "D05 metrics[1].id",
    ]);
  });
});

describe("resolveParams", () => {
  test("fills defaults and keeps given values", () => {
    const r = resolveParams(descriptor(), { servers: 8, mode: "lifo" });
    expect(r).toEqual({ problems: [], values: { servers: 8, mu: 10, mode: "lifo", warm: false } });
  });

  test("collects every problem and never clamps", () => {
    const r = resolveParams(descriptor(), {
      servers: 65,
      mu: Number.NaN,
      mode: "random",
      warm: "yes",
      extra: 1,
    });
    expect(r.problems.map((p) => `${p.rule} ${p.path}`)).toEqual([
      "C03 params.extra",
      "C04 params.servers",
      "C04 params.mu",
      "C04 params.mode",
      "C04 params.warm",
    ]);
    expect("values" in r).toBe(false);
  });

  test("an integer parameter refuses a fraction", () => {
    expect(resolveParams(descriptor(), { servers: 2.5 }).problems).toHaveLength(1);
  });

  test("inherited object keys are not parameters", () => {
    expect(resolveParams(descriptor(), { toString: 1 }).problems.map((p) => p.rule)).toEqual([
      "C03",
    ]);
  });
});

describe("Registry", () => {
  test("registers, finds and lists components with their trust", () => {
    const registry = new Registry();
    registry.register(module(), "curated");
    registry.register(module(descriptor({ id: "limiter" })));
    expect(registry.get("service")?.trust).toBe("curated");
    expect(registry.get("limiter")?.trust).toBe("unverified");
    expect(registry.get("nope")).toBeUndefined();
    expect(registry.list().map((e) => e.module.descriptor.id)).toEqual(["service", "limiter"]);
  });

  test("refuses a duplicate id and an inconsistent descriptor, with the problem list", () => {
    const registry = new Registry();
    registry.register(module());
    expect(() => registry.register(module())).toThrow(RegistryError);
    try {
      registry.register(module(descriptor({ id: "BAD" })));
      expect.unreachable();
    } catch (error) {
      expect((error as RegistryError).problems.map((p) => p.rule)).toEqual(["D01"]);
    }
    expect(registry.list()).toHaveLength(1);
  });
});

describe("Network", () => {
  const build = (): { network: Network; registry: Registry } => {
    const registry = new Registry();
    registry.register(module());
    return { network: new Network(new Kernel(), registry, 1), registry };
  };

  test("creates nodes in order with resolved params and wires edges in call order", () => {
    const { network } = build();
    const a = network.add("a", "service");
    const b = network.add("b", "service", { servers: 2 });
    const c = network.add("c", "service");
    network.connect("a", "c");
    network.connect("a", "b");
    expect([a.index, b.index, c.index]).toEqual([0, 1, 2]);
    expect(a.downstream.map((n) => n.id)).toEqual(["c", "b"]);
    expect(network.nodes.map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(network.node("b")).toBe(b);
  });

  test("the component sees resolved params and the live downstream list", () => {
    const registry = new Registry();
    const seen = new Map<
      string,
      { servers: unknown; downstreamAtCreate: number; downstream: readonly Node[] }
    >();
    registry.register({
      descriptor: descriptor(),
      create: (e) => {
        seen.set(e.id, {
          servers: e.params["servers"],
          downstreamAtCreate: e.downstream.length,
          downstream: e.downstream,
        });
        return function* () {
          yield reply("ok");
        };
      },
    });
    const network = new Network(new Kernel(), registry, 42);
    network.add("a", "service", { servers: 3 });
    network.add("b", "service");
    network.connect("a", "b");
    expect(seen.get("a")?.servers).toBe(3);
    expect(seen.get("b")?.servers).toBe(4); // the default
    expect(seen.get("a")?.downstreamAtCreate).toBe(0);
    expect(seen.get("a")?.downstream.map((n) => n.id)).toEqual(["b"]); // filled by connect, after create
  });

  test("rejects unknown types, duplicate ids, bad params and bad edges with rule ids", () => {
    const { network } = build();
    network.add("a", "service");
    const rules = (f: () => void): string[] => {
      try {
        f();
      } catch (error) {
        return (error as RegistryError).problems.map((p) => p.rule);
      }
      return [];
    };
    expect(rules(() => network.add("x", "cache"))).toEqual(["C03"]);
    expect(rules(() => network.add("a", "service"))).toEqual(["C13"]);
    expect(rules(() => network.add("y", "service", { servers: 0 }))).toEqual(["C04"]);
    expect(rules(() => network.connect("a", "zzz"))).toEqual(["C13"]);
    expect(rules(() => network.connect("a", "a"))).toEqual(["C13"]);
    expect(network.node("x")).toBeUndefined();
    expect(network.nodes).toHaveLength(1);
  });

  test("the same seed gives the same stream per node and purpose, other nodes are independent", () => {
    const draws = new Map<string, number[]>();
    const registry = new Registry();
    registry.register({
      descriptor: descriptor(),
      create: (e) => {
        draws.set(e.id, [e.rng("p").uniform(), e.rng("q").uniform()]);
        return function* () {
          yield reply("ok");
        };
      },
    });
    const make = (seed: number): void => {
      const network = new Network(new Kernel(), registry, seed);
      network.add("a", "service");
      network.add("b", "service");
    };
    make(1);
    const first = new Map(draws);
    make(1);
    expect(draws).toEqual(first);
    expect(first.get("a")).not.toEqual(first.get("b"));
    make(2);
    expect(draws.get("a")).not.toEqual(first.get("a"));
  });
});
