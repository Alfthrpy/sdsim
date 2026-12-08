import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { curated } from "../../packages/components/src/index.ts";
import {
  breakingChanges,
  buildCatalog,
  checkCatalog,
  checkLabAgainstCatalog,
  checkSemver,
  loadYaml,
  type Catalog,
  type CatalogContext,
  type CatalogEntry,
} from "../src/index.ts";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const VERSION = "0.1.0";

const labels = loadYaml(read("../i18n/id.yaml")) as Record<string, string>;
const testDir = new URL("../../packages/components/test/", import.meta.url);
const evidenceTitles = new Set(
  readdirSync(testDir)
    .filter((name) => name.endsWith(".test.ts"))
    .flatMap((name) =>
      [...readFileSync(new URL(name, testDir), "utf8").matchAll(/describe\("([^"]+)"/g)].map(
        (m) => m[1] as string,
      ),
    ),
);
const context: CatalogContext = { labels, evidenceTitles, changelog: read("../CHANGELOG.md") };

const catalog = buildCatalog({
  contract_version: VERSION,
  components: JSON.parse(JSON.stringify(curated.map((m) => m.descriptor))) as CatalogEntry[],
});
const clone = (): Catalog => JSON.parse(JSON.stringify(catalog)) as Catalog;

describe("the committed catalog (contract/catalog.json)", () => {
  test("is exactly what the curated descriptors generate (npm run catalog rewrites it)", async () => {
    const text = `${JSON.stringify(catalog, null, 2)}\n`;
    await expect(text).toMatchFileSnapshot("../catalog.json");
  });

  test("has a checksum that changes with any change of content (C11)", () => {
    const sum = (c: Catalog): string =>
      createHash("sha256").update(JSON.stringify(c)).digest("hex");
    const changed = clone();
    (changed.components[0] as CatalogEntry).label_key = "component.other";
    expect(sum(changed)).not.toBe(sum(catalog));
    expect(sum(clone())).toBe(sum(catalog));
  });

  test("lists the curated components in id order", () => {
    expect(catalog.components.map((c) => c.id)).toEqual(curated.map((m) => m.descriptor.id).sort());
  });

  test("passes S01, L01, S05 (and S06 with no registry at hand)", () => {
    expect(checkCatalog(catalog, context)).toEqual([]);
  });
});

describe("S01, L01, S05 and S06 catch what they are for", () => {
  const rules = (c: Catalog, ctx: CatalogContext = context): string[] =>
    checkCatalog(c, ctx).map((p) => p.rule);

  test("S01: an invalid descriptor, a duplicate id, a version with no changelog entry", () => {
    const broken = clone();
    (broken.components[0] as unknown as Record<string, unknown>)["parameters"] = "none";
    expect(rules(broken)).toContain("S01");
    const twice = clone();
    twice.components.push(twice.components[0] as CatalogEntry);
    expect(rules(twice)).toContain("S01");
    expect(rules({ ...clone(), contract_version: "9.9.9" })).toEqual(["S01"]);
    expect(rules({ ...clone(), contract_version: "next" })).toContain("S01");
  });

  test("L01: a label key with no Indonesian string", () => {
    const c = clone();
    (c.components[0] as CatalogEntry).label_key = "component.nope";
    const found = checkCatalog(c, context).filter((p) => p.rule === "L01");
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("component.nope");
  });

  test("S05: modeled evidence that is not a test title (and an illustrative entry with no assumption fails S01)", () => {
    const c = clone();
    const modeled = c.components.find((e) => e.honesty.label === "modeled") as CatalogEntry;
    modeled.honesty.evidence = ["V1.ghost.test"];
    expect(checkCatalog(c, context).filter((p) => p.rule === "S05")).toHaveLength(1);
    const d = clone();
    const entry = d.components[0] as CatalogEntry;
    entry.honesty = { label: "illustrative" };
    // the schema already refuses this (S01); the S05 branch is the second line of defense
    expect(rules(d)).toContain("S01");
  });

  test("S06: a source that the sdlab registry does not have", () => {
    const c = clone();
    (c.components[0] as CatalogEntry).honesty.sources = ["real-source", "made-up"];
    const ctx = { ...context, registryIds: new Set(["real-source"]) };
    const found = checkCatalog(c, ctx).filter((p) => p.rule === "S06");
    expect(found.map((p) => p.message)).toEqual(['"made-up" is not in the sdlab registry']);
    expect(rules(c)).not.toContain("S06"); // skipped without a registry
  });
});

describe("S02 semver guard", () => {
  const next = (change: (c: Catalog) => void, version: string): Catalog => {
    const c = clone();
    change(c);
    c.contract_version = version;
    return c;
  };
  const db = (c: Catalog): CatalogEntry => c.components.find((e) => e.id === "db") as CatalogEntry;

  test("lists removals, narrowed ranges, changed defaults and removed enum values", () => {
    const changed = next((c) => {
      c.components = c.components.filter((e) => e.id !== "service");
      const pool = db(c).parameters.find((p) => p.id === "pool");
      if (pool !== undefined) {
        pool.max = 100;
        pool.min = 2;
        pool.default = 5;
      }
      db(c).parameters = db(c).parameters.filter((p) => p.id !== "write_ms");
      const cache = c.components.find((e) => e.id === "cache") as CatalogEntry;
      const mode = cache.parameters.find((p) => p.id === "mode");
      if (mode !== undefined) mode.values = ["look-aside"];
    }, "0.2.0");
    expect(breakingChanges(catalog, changed).sort()).toEqual([
      'components/cache.mode: value "read-through" removed',
      "components/db.pool: default changed from 10 to 5",
      "components/db.pool: maximum lowered from 1024 to 100",
      "components/db.pool: minimum raised from 1 to 2",
      "components/db.write_ms: parameter removed or renamed",
      "components/service: removed or renamed",
    ]);
  });

  test("adding ids, parameters and wider ranges is not breaking", () => {
    const wider = next((c) => {
      const pool = db(c).parameters.find((p) => p.id === "pool");
      if (pool !== undefined) pool.max = 2048;
      db(c).parameters.push({
        id: "extra",
        label_key: "param.pool",
        kind: "integer",
        unit: "count",
        min: 0,
        max: 1,
        default: 0,
      });
      c.components.push({ ...db(c), id: "db-two" });
    }, "0.2.0");
    expect(breakingChanges(catalog, wider)).toEqual([]);
  });

  test("during 0.x a break is only noted; from 1.0.0 it needs a major bump", () => {
    const gone = (version: string, from: string): ReturnType<typeof checkSemver> => {
      const before = { ...clone(), contract_version: from };
      const after = next((c) => {
        c.components = c.components.filter((e) => e.id !== "service");
      }, version);
      return checkSemver(before, after);
    };
    expect(gone("0.2.0", "0.1.0")).toMatchObject({ problems: [] });
    expect(gone("0.2.0", "0.1.0").notes).toHaveLength(1);
    expect(gone("1.1.0", "1.0.0").problems.map((p) => p.rule)).toEqual(["S02"]);
    expect(gone("2.0.0", "1.4.0").problems).toEqual([]);
  });
});

describe("C03 and C04 against the catalog", () => {
  const lab = (): Record<string, unknown> =>
    loadYaml(read("../fixtures/valid/caching-basics.yaml")) as Record<string, unknown>;
  interface Spec {
    topology: { nodes: Array<{ type: string; params: Record<string, unknown> }> };
    allowed_edits: Array<Record<string, unknown>>;
  }
  const node = (s: Spec, i: number): Spec["topology"]["nodes"][number] =>
    s.topology.nodes[i] as Spec["topology"]["nodes"][number];
  const edit = (s: Spec, i: number): Record<string, unknown> =>
    s.allowed_edits[i] as Record<string, unknown>;
  const patch = (change: (spec: Spec) => void) => {
    const spec = lab() as unknown as Spec;
    change(spec);
    return checkLabAgainstCatalog(spec, catalog).map((p) => `${p.rule} ${p.path}`);
  };

  test("the real caching lab fits the catalog", () => {
    expect(checkLabAgainstCatalog(lab(), catalog)).toEqual([]);
  });

  test("C03: an unknown component", () => {
    expect(patch((s) => (node(s, 2).type = "memcached"))).toEqual(["C03 /topology/nodes/2/type"]);
  });

  test("C04: keys and skew on the cache node (R24) are refused: they belong to traffic", () => {
    expect(
      patch((s) => {
        node(s, 2).params.keys = 10000;
        node(s, 2).params.skew = 1;
      }),
    ).toEqual(["C04 /topology/nodes/2/params/keys", "C04 /topology/nodes/2/params/skew"]);
  });

  test("C04: values outside a range, of the wrong kind or not in an enum", () => {
    expect(
      patch((s) => {
        node(s, 3).params.pool = 0;
        node(s, 3).params.read_ms = "fast";
        node(s, 2).params.mode = "write-back";
        node(s, 1).params.threads = 2.5;
        node(s, 0).params.retries = 3; // retries are not built yet
      }).sort(),
    ).toEqual([
      "C04 /topology/nodes/0/params/retries",
      "C04 /topology/nodes/1/params/threads",
      "C04 /topology/nodes/2/params/mode",
      "C04 /topology/nodes/3/params/pool",
      "C04 /topology/nodes/3/params/read_ms",
    ]);
  });

  test("C04: an allowed edit on a parameter that does not exist, or wider than its range", () => {
    expect(
      patch((s) => {
        edit(s, 0).max = 150;
        s.allowed_edits.push({ node: "db", param: "cores", min: 1, max: 4 });
      }),
    ).toEqual(["C04 /allowed_edits/0/max", "C04 /allowed_edits/2/param"]);
  });

  test("the labs of sdlab that use cores or index_count fail (OD-5: sdlab reduces them)", () => {
    expect(
      patch((s) => {
        node(s, 3).params.cores = 4;
      }),
    ).toEqual(["C04 /topology/nodes/3/params/cores"]);
  });
});
