import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { loadYaml } from "../../../contract/src/index.ts";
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
      "D03 parameters[1].default",
      "D04 parameters[1].id",
      "D03 parameters[2].default",
      "D01 parameters[3].id",
      "D03 parameters[3].default",
      "D05 metrics[1].id",
    ]);
  });
});

describe("checkDescriptor: structure (D09), never a crash", () => {
  const rules = (d: unknown): string[] =>
    checkDescriptor(d as ComponentDescriptor).map((p) => `${p.rule} ${p.path}`);

  test("malformed shapes are problems", () => {
    expect(rules(null)).toEqual(["D09 "]);
    expect(rules({ ...descriptor(), metrics: [] })).toEqual(["D09 metrics"]);
    expect(rules({ ...descriptor(), parameters: undefined })).toEqual(["D09 parameters"]);
    expect(rules({ ...descriptor(), honesty: undefined })).toEqual(["D09 honesty"]);
    expect(rules({ ...descriptor(), kind: "policy" })).toEqual(["D09 kind"]);
  });

  test("numbers must be finite, step above 0, enum values unique, units and label keys well formed", () => {
    const param = (over: object) => ({
      ...descriptor(),
      parameters: [
        {
          id: "x",
          label_key: "param.x",
          kind: "number",
          unit: "ms",
          min: 0,
          max: 5,
          default: 1,
          ...over,
        },
      ],
    });
    expect(rules(param({ default: Number.NaN }))).toEqual(["D09 parameters[0].default"]);
    expect(rules(param({ max: Infinity }))).toEqual(["D09 parameters[0].max"]);
    expect(rules(param({ step: 0 }))).toEqual(["D09 parameters[0].step"]);
    expect(rules(param({ unit: "parsecs" }))).toEqual(["D09 parameters[0].unit"]);
    expect(rules(param({ label_key: "Param X" }))).toEqual(["D09 parameters[0].label_key"]);
    expect(rules(param({ kind: "enum", values: ["a", "a"], default: "a" }))).toEqual([
      "D09 parameters[0].values",
    ]);
    expect(rules(param({ kind: "enum", values: [], default: "a" }))).toEqual([
      "D09 parameters[0].values",
    ]);
    expect(rules(param({ kind: "set" }))).toEqual(["D09 parameters[0].kind"]);
  });

  test("an id the schema accepts (digit first) is accepted here too", () => {
    expect(rules({ ...descriptor(), id: "3pc" })).toEqual([]);
  });

  test("every descriptor fixture of the contract: valid ones pass, invalid ones never crash", () => {
    const cases = loadYaml(
      readFileSync(new URL("../../../contract/fixtures/descriptors.yaml", import.meta.url), "utf8"),
    ) as Array<{ name: string; valid: boolean; descriptor: { kind?: string } }>;
    let components = 0;
    for (const c of cases) {
      if (c.descriptor.kind !== "component") continue; // policies and scenarios come with their own tickets
      components++;
      const problems = checkDescriptor(c.descriptor as ComponentDescriptor);
      if (c.valid) expect(problems, c.name).toEqual([]);
    }
    expect(components).toBeGreaterThanOrEqual(3);
  });
});

describe("checkDescriptor: honesty block (D07, D08)", () => {
  const rules = (honesty: unknown): string[] =>
    checkDescriptor(descriptor({ honesty: honesty as ComponentDescriptor["honesty"] })).map(
      (p) => `${p.rule} ${p.path}`,
    );

  test("accepts each label with what it needs", () => {
    expect(
      rules({ label: "modeled", evidence: ["V1.mm1.rho08", "V10.lb.detection-window"] }),
    ).toEqual([]);
    expect(rules({ label: "illustrative", assumption: "A-M4" })).toEqual([]);
    expect(rules({ label: "not-modeled" })).toEqual([]);
  });

  test("modeled needs evidence ids of kind V1, V3, V4 or V10", () => {
    expect(rules({ label: "modeled" })).toEqual(["D07 honesty.evidence"]);
    expect(rules({ label: "modeled", evidence: [] })).toEqual(["D07 honesty.evidence"]);
    expect(rules({ label: "modeled", evidence: ["V1.ok", "V2.little", "V6.golden"] })).toEqual([
      "D07 honesty.evidence[1]",
      "D07 honesty.evidence[2]",
    ]);
  });

  test("illustrative needs an A-id; not-modeled carries neither", () => {
    expect(rules({ label: "illustrative" })).toEqual(["D08 honesty.assumption"]);
    expect(rules({ label: "illustrative", assumption: "pool curve" })).toEqual([
      "D08 honesty.assumption",
    ]);
    expect(rules({ label: "not-modeled", assumption: "A-M1" })).toEqual(["D08 honesty"]);
    expect(rules({ label: "verified" })).toEqual(["D07 honesty.label"]);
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
      "C13 params.extra",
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
      "C13",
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

  test("rng(purpose) is one continuing stream per purpose, independent between purposes", () => {
    const registry = new Registry();
    let env: Parameters<ComponentModule["create"]>[0] | undefined;
    registry.register({
      descriptor: descriptor(),
      create: (e) => {
        env = e;
        return function* () {
          yield reply("ok");
        };
      },
    });
    new Network(new Kernel(), registry, 3).add("a", "service");
    const p = env?.rng("p");
    expect(env?.rng("p")).toBe(p);
    const first = p?.uniform();
    expect(p?.uniform()).not.toBe(first);
    expect(env?.rng("q").uniform()).not.toBe(first);
  });
});
