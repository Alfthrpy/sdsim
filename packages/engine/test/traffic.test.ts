import { describe, expect, test } from "vitest";
import {
  Kernel,
  Network,
  Registry,
  RegistryError,
  reply,
  stream,
  zipfSampler,
} from "../src/index.ts";
import { deterministicExp, inversePower } from "../src/rng/exp.ts";
import { zipfProbability } from "../src/rng/zipf.ts";
import { resolveTraffic } from "../src/registry/traffic.ts";

describe("deterministicExp and inversePower", () => {
  test("agree with Math.exp (1e-14 for |y| <= 42, 1e-13 down to -700) and Math.pow (1e-13)", () => {
    for (let y = -700; y <= 0; y += 0.37) {
      const bound = y >= -42 ? 1e-14 : 1e-13; // the Zipf range is |y| <= 42
      expect(Math.abs(deterministicExp(y) - Math.exp(y)) / Math.exp(y)).toBeLessThan(bound);
    }
    for (const s of [0.1, 0.5, 1, 1.2, 2, 3]) {
      for (const k of [1, 2, 3, 10, 999, 1_000_000]) {
        const want = Math.pow(k, -s);
        expect(Math.abs(inversePower(k, s) - want) / want).toBeLessThan(1e-13);
      }
    }
  });

  test("exact at the edges: exp(0) = 1, k = 1 and s = 0 give 1, out-of-range is refused", () => {
    expect(deterministicExp(0)).toBe(1);
    expect(inversePower(1, 3)).toBe(1);
    expect(inversePower(500, 0)).toBe(1);
    expect(() => deterministicExp(0.5)).toThrow(RangeError);
    expect(() => deterministicExp(-701)).toThrow(RangeError);
  });
});

describe("zipfSampler", () => {
  test("frequencies match (i + 1)^-skew / H: chi-square over 20 keys", () => {
    const keys = 20;
    const skew = 0.8;
    const draw = zipfSampler(keys, skew, stream(3, "z", "keys"));
    const n = 200_000;
    const counts = new Array<number>(keys).fill(0);
    for (let i = 0; i < n; i++) {
      const key = draw();
      counts[key] = (counts[key] as number) + 1;
    }
    let chi2 = 0;
    for (let i = 0; i < keys; i++) {
      const expected = n * zipfProbability(keys, skew, i);
      chi2 += ((counts[i] as number) - expected) ** 2 / expected;
    }
    expect(chi2).toBeLessThan(43.8); // 19 degrees of freedom, 99.9% point
  });

  test("probabilities sum to 1, and key 0 is the hottest", () => {
    let sum = 0;
    for (let i = 0; i < 50; i++) sum += zipfProbability(50, 1.5, i);
    expect(sum).toBeCloseTo(1, 12);
    expect(zipfProbability(50, 1.5, 0)).toBeGreaterThan(zipfProbability(50, 1.5, 1));
  });

  test("skew 0 and one key build no table; the same seed gives the same keys; bad input is refused", () => {
    const a = zipfSampler(1000, 1, stream(1, "z", "k"));
    const b = zipfSampler(1000, 1, stream(1, "z", "k"));
    expect(Array.from({ length: 20 }, a)).toEqual(Array.from({ length: 20 }, b));
    const u = zipfSampler(7, 0, stream(1, "z", "k"));
    expect(Array.from({ length: 200 }, u).every((k) => k >= 0 && k < 7)).toBe(true);
    expect(() => zipfSampler(0, 1, stream(1, "z", "k"))).toThrow(RangeError);
    expect(() => zipfSampler(10, 4, stream(1, "z", "k"))).toThrow(RangeError);
    expect(() => zipfSampler(1.5, 1, stream(1, "z", "k"))).toThrow(RangeError);
  });

  test("pinned draws: the first keys of a fixed stream do not change (same in every engine)", () => {
    const draw = zipfSampler(1000, 1.1, stream(7, "client", "keys"));
    expect(Array.from({ length: 12 }, draw)).toEqual([10, 2, 3, 35, 1, 178, 73, 490, 3, 0, 4, 39]);
  });
});

describe("resolveTraffic and Network.traffic", () => {
  test("defaults: all reads, 1000 keys, uniform", () => {
    expect(resolveTraffic({ schedule: [{ at_s: 0, rate: 5 }] })).toEqual({
      schedule: [{ at_s: 0, rate: 5 }],
      readShare: 1,
      keys: 1000,
      skew: 0,
    });
  });

  test("every bad field is reported with its path (C04)", () => {
    try {
      resolveTraffic({
        schedule: [
          { at_s: 5, rate: 1 },
          { at_s: 3, rate: -1 },
          { at_s: 4000, rate: 600 },
        ],
        read_share: 2,
        keys: 0,
        skew: 4,
      });
      throw new Error("expected a RegistryError");
    } catch (error) {
      expect(error).toBeInstanceOf(RegistryError);
      expect((error as RegistryError).problems.map((p) => p.path)).toEqual([
        "traffic.schedule[1].at_s",
        "traffic.schedule[1].rate",
        "traffic.schedule[2].at_s",
        "traffic.schedule[2].rate",
        "traffic.read_share",
        "traffic.keys",
        "traffic.skew",
      ]);
    }
  });

  test("steps at the same time are allowed (the last one wins), a malformed step is a RegistryError", () => {
    expect(() =>
      resolveTraffic({
        schedule: [
          { at_s: 0, rate: 5 },
          { at_s: 0, rate: 1 },
        ],
      }),
    ).not.toThrow();
    expect(() => resolveTraffic({ schedule: [null as never] })).toThrow(RegistryError);
    expect(() => resolveTraffic({ schedule: "x" as never })).toThrow(RegistryError);
  });

  test("a component sees the resolved traffic of its network, and the default is no arrivals", () => {
    const registry = new Registry();
    const seen: unknown[] = [];
    registry.register({
      descriptor: {
        kind: "component",
        id: "peek",
        label_key: "component.peek",
        parameters: [],
        metrics: [
          { id: "latency_ms", label_key: "metric.latency-ms", unit: "ms", aggregates: ["mean"] },
        ],
        honesty: { label: "illustrative", assumption: "A-M1" },
      },
      create: (env) => {
        seen.push(env.traffic);
        return function* () {
          yield reply("ok");
        };
      },
    });
    new Network(new Kernel(), registry, 1, {
      traffic: { schedule: [{ at_s: 0, rate: 3 }], keys: 5 },
    }).add("a", "peek");
    new Network(new Kernel(), registry, 1).add("b", "peek");
    expect((seen[0] as { keys: number }).keys).toBe(5);
    expect((seen[1] as { schedule: unknown[] }).schedule).toEqual([]);
  });
});
