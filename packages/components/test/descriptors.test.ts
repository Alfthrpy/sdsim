import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { loadYaml, validateDescriptor } from "../../../contract/src/index.ts";
import { Network, Kernel, Registry, resolveParams } from "@sdsim/engine";
import { curated } from "../src/index.ts";

const labels = loadYaml(
  readFileSync(new URL("../../../contract/i18n/id.yaml", import.meta.url), "utf8"),
) as Record<string, string>;
const testDir = new URL("./", import.meta.url);
const oracleSource = readdirSync(testDir)
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => readFileSync(new URL(name, testDir), "utf8"))
  .join("\n");

describe.each(curated.map((m) => [m.descriptor.id, m] as const))("%s", (_id, module) => {
  const d = module.descriptor;

  test("is a valid descriptor for the contract schema", () => {
    const verdict = validateDescriptor(d);
    expect(verdict.problems).toEqual([]);
    expect(verdict.valid).toBe(true);
  });

  test("every label and description key has an Indonesian string (L01)", () => {
    const keys = [
      d.label_key,
      ...(d.description_key === undefined ? [] : [d.description_key]),
      ...d.parameters.map((p) => p.label_key),
      ...d.metrics.map((m) => m.label_key),
    ];
    expect(keys.filter((key) => labels[key] === undefined)).toEqual([]);
  });

  test("every evidence id is the title of a describe block in a test file", () => {
    if (d.honesty.label !== "modeled") throw new Error("expected a modeled component");
    for (const id of d.honesty.evidence) {
      expect(oracleSource, id).toContain(`describe("${id}"`);
    }
  });

  test("the defaults are inside their own ranges and build a node", () => {
    const registry = new Registry();
    registry.register(module);
    expect(resolveParams(d, {}).problems).toEqual([]);
    const network = new Network(new Kernel(), registry, 1);
    expect(network.add("n", d.id).id).toBe("n");
  });

  test("values outside a range are refused, never clamped (C04)", () => {
    for (const p of d.parameters) {
      if (p.kind !== "number" && p.kind !== "integer") continue;
      expect(resolveParams(d, { [p.id]: p.max + 1 }).problems.map((x) => x.rule)).toEqual(["C04"]);
      expect(resolveParams(d, { [p.id]: p.min - 1 }).problems.map((x) => x.rule)).toEqual(["C04"]);
    }
  });
});

test("every evidence id in a descriptor is used by exactly one component", () => {
  const ids = curated.flatMap((m) =>
    m.descriptor.honesty.label === "modeled" ? m.descriptor.honesty.evidence : [],
  );
  expect(new Set(ids).size).toBe(ids.length);
});

test("a caching lab's api-server parameters (instances 2, threads 16, service_ms 5) resolve", () => {
  const apiServer = curated.find((m) => m.descriptor.id === "api-server");
  if (apiServer === undefined) throw new Error("no api-server");
  const resolved = resolveParams(apiServer.descriptor, {
    instances: 2,
    threads: 16,
    service_ms: 5,
  });
  expect(resolved.problems).toEqual([]);
});
