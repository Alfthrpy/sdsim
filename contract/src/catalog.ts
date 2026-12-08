import { validateDescriptor } from "./validate.ts";

/**
 * The catalog: what the simulator can simulate, generated from the curated descriptors (ADR 0003 #1) and
 * committed as `contract/catalog.json`. These functions are pure (no file or network access) so the lab
 * runtime can use them in a browser; the build test supplies the files.
 */

/** The parts of a descriptor the catalog checks read (the schema checks the rest). */
export interface CatalogParameter {
  id: string;
  label_key: string;
  kind: "number" | "integer" | "enum" | "boolean";
  unit: string;
  min?: number;
  max?: number;
  values?: string[];
  default: number | string | boolean;
}

export interface CatalogEntry {
  kind: string;
  id: string;
  label_key: string;
  description_key?: string;
  parameters: CatalogParameter[];
  metrics: Array<{ id: string; label_key: string; unit: string; aggregates: string[] }>;
  honesty: { label: string; evidence?: string[]; assumption?: string; sources?: string[] };
  [other: string]: unknown;
}

export interface Catalog {
  contract_version: string;
  components: CatalogEntry[];
  policies: CatalogEntry[];
  scenarios: CatalogEntry[];
}

/** One failed check: the rule id of `contract/RULES.md` or the master plan, where, and why. */
export interface CatalogProblem {
  rule: string;
  path: string;
  message: string;
}

const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** Sort the entries by id so the committed file does not depend on registration order. */
export function buildCatalog(input: {
  contract_version: string;
  components: readonly CatalogEntry[];
  policies?: readonly CatalogEntry[];
  scenarios?: readonly CatalogEntry[];
}): Catalog {
  return {
    contract_version: input.contract_version,
    components: [...input.components].sort(byId),
    policies: [...(input.policies ?? [])].sort(byId),
    scenarios: [...(input.scenarios ?? [])].sort(byId),
  };
}

const sections = ["components", "policies", "scenarios"] as const;

function* entries(catalog: Catalog): Generator<{ path: string; entry: CatalogEntry }> {
  for (const section of sections) {
    for (const [i, entry] of catalog[section].entries()) yield { path: `/${section}/${i}`, entry };
  }
}

export interface CatalogContext {
  /** The Indonesian strings (`i18n/id.yaml`). */
  labels: Readonly<Record<string, string>>;
  /** Titles of the `describe` blocks of the validation tests: the ids an `evidence` list may name. */
  evidenceTitles: ReadonlySet<string>;
  /** `CHANGELOG.md`. */
  changelog: string;
  /** Ids of the sdlab registry (`references/registry.yaml`), when it is at hand; S06 is skipped without it. */
  registryIds?: ReadonlySet<string>;
}

/**
 * S01 (every entry is valid against `descriptor.schema.json`, ids are unique, the changelog has an entry for
 * the version), L01 (every label and description key exists in `id.yaml`), S05 (a `modeled` entry names
 * evidence that is the title of a test; an `illustrative` entry names its assumption, which the schema
 * checks) and S06 (every `sources` id exists in the sdlab registry).
 */
export function checkCatalog(catalog: Catalog, context: CatalogContext): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  const add = (rule: string, path: string, message: string): void => {
    problems.push({ rule, path, message });
  };
  if (!/^\d+\.\d+\.\d+$/.test(catalog.contract_version)) {
    add("S01", "/contract_version", "not a semantic version");
  } else if (
    !new RegExp(`^## ${catalog.contract_version.replaceAll(".", "\\.")}\\b`, "m").test(
      context.changelog,
    )
  ) {
    add("S01", "/contract_version", `CHANGELOG.md has no "## ${catalog.contract_version}" entry`);
  }
  const seen = new Set<string>();
  for (const { path, entry } of entries(catalog)) {
    const verdict = validateDescriptor(entry);
    for (const p of verdict.problems) {
      add(
        "S01",
        `${path}${p.path}`,
        `${p.keyword}${p.property ? ` ${p.property}` : ""}: ${p.message}`,
      );
    }
    const key = `${entry.kind}:${entry.id}`;
    if (seen.has(key)) add("S01", path, `${entry.kind} "${entry.id}" appears twice`);
    seen.add(key);
    if (!verdict.valid) continue; // the other checks read a well-formed entry

    const keys = [
      entry.label_key,
      ...(entry.description_key === undefined ? [] : [entry.description_key]),
      ...entry.parameters.map((p) => p.label_key),
      ...entry.metrics.map((m) => m.label_key),
    ];
    for (const k of keys) {
      if (context.labels[k] === undefined) {
        add("L01", path, `no Indonesian string for "${k}" in i18n/id.yaml`);
      }
    }

    if (entry.honesty.label === "modeled") {
      const evidence = entry.honesty.evidence ?? [];
      if (evidence.length === 0) add("S05", `${path}/honesty`, "a modeled entry names no evidence");
      for (const id of evidence) {
        if (!context.evidenceTitles.has(id)) {
          add("S05", `${path}/honesty/evidence`, `"${id}" is not the title of a validation test`);
        }
      }
    } else if (entry.honesty.label === "illustrative" && entry.honesty.assumption === undefined) {
      add("S05", `${path}/honesty`, "an illustrative entry names no assumption");
    }

    if (context.registryIds !== undefined) {
      for (const id of entry.honesty.sources ?? []) {
        if (!context.registryIds.has(id)) {
          add("S06", `${path}/honesty/sources`, `"${id}" is not in the sdlab registry`);
        }
      }
    }
  }
  return problems;
}

/** What changed between two catalogs in a way that can break a lab spec written for the earlier one. */
export function breakingChanges(previous: Catalog, next: Catalog): string[] {
  const out: string[] = [];
  for (const section of sections) {
    const now = new Map(next[section].map((e) => [e.id, e] as const));
    for (const before of previous[section]) {
      const after = now.get(before.id);
      if (after === undefined) {
        out.push(`${section}/${before.id}: removed or renamed`);
        continue;
      }
      const params = new Map(after.parameters.map((p) => [p.id, p] as const));
      for (const p of before.parameters) {
        const q = params.get(p.id);
        const where = `${section}/${before.id}.${p.id}`;
        if (q === undefined) {
          out.push(`${where}: parameter removed or renamed`);
          continue;
        }
        if (q.kind !== p.kind) out.push(`${where}: kind changed from ${p.kind} to ${q.kind}`);
        if (p.min !== undefined && q.min !== undefined && q.min > p.min) {
          out.push(`${where}: minimum raised from ${p.min} to ${q.min}`);
        }
        if (p.max !== undefined && q.max !== undefined && q.max < p.max) {
          out.push(`${where}: maximum lowered from ${p.max} to ${q.max}`);
        }
        if (p.default !== q.default)
          out.push(`${where}: default changed from ${p.default} to ${q.default}`);
        for (const v of p.values ?? []) {
          if (!(q.values ?? []).includes(v)) out.push(`${where}: value "${v}" removed`);
        }
      }
      const metrics = new Set(after.metrics.map((m) => m.id));
      for (const m of before.metrics) {
        if (!metrics.has(m.id)) out.push(`${section}/${before.id}: metric ${m.id} removed`);
      }
    }
  }
  return out;
}

const major = (version: string): number => Number(version.split(".")[0]);

/**
 * S02: against the catalog of the previous release, a removed or renamed id, a narrowed range, a changed
 * default or a changed kind is a breaking change, and a breaking change needs a higher major version. During
 * 0.x a minor may break (PLAN 9.6), so the problems are reported only from 1.0.0 on; `notes` always lists
 * them.
 */
export function checkSemver(
  previous: Catalog,
  next: Catalog,
): { problems: CatalogProblem[]; notes: string[] } {
  const notes = breakingChanges(previous, next);
  const enforced =
    major(previous.contract_version) >= 1 &&
    major(next.contract_version) <= major(previous.contract_version);
  const problems = enforced
    ? notes.map((message) => ({
        rule: "S02",
        path: "/",
        message: `breaking change without a major bump: ${message}`,
      }))
    : [];
  return { problems, notes };
}

const nodesOf = (
  spec: unknown,
): Array<{ id: string; type: string; params: Record<string, unknown> }> => {
  const nodes = (spec as { topology?: { nodes?: unknown } }).topology?.nodes;
  return Array.isArray(nodes)
    ? (nodes as Array<{ id: string; type: string; params: Record<string, unknown> }>)
    : [];
};

/** What a catalog says about one parameter value: why it is not accepted, or undefined if it is. */
function refuse(p: CatalogParameter, value: unknown): string | undefined {
  if (p.kind === "boolean") return typeof value === "boolean" ? undefined : "must be true or false";
  if (p.kind === "enum") {
    return typeof value === "string" && (p.values ?? []).includes(value)
      ? undefined
      : `must be one of ${(p.values ?? []).join(", ")}`;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return "must be a number";
  if (p.kind === "integer" && !Number.isInteger(value)) return "must be an integer";
  if (p.min !== undefined && value < p.min) return `must be at least ${p.min}`;
  if (p.max !== undefined && value > p.max) return `must be at most ${p.max}`;
  return undefined;
}

/**
 * C03 (a node's type is a component of the catalog) and C04 (each node parameter exists, has a value of its
 * kind inside its range; each allowed edit names an existing parameter, inside the catalog range). Metric,
 * scenario and policy ids are not checked here: their lists are aligned with the lab specs in S-108 and
 * S-030a.
 */
export function checkLabAgainstCatalog(spec: unknown, catalog: Catalog): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  const add = (rule: string, path: string, message: string): void => {
    problems.push({ rule, path, message });
  };
  const components = new Map(catalog.components.map((c) => [c.id, c] as const));
  const typeOf = new Map<string, CatalogEntry>();
  for (const [i, node] of nodesOf(spec).entries()) {
    const entry = components.get(node.type);
    if (entry === undefined) {
      add("C03", `/topology/nodes/${i}/type`, `no component "${node.type}" in the catalog`);
      continue;
    }
    typeOf.set(node.id, entry);
    const declared = new Map(entry.parameters.map((p) => [p.id, p] as const));
    for (const [name, value] of Object.entries(node.params ?? {})) {
      const p = declared.get(name);
      const at = `/topology/nodes/${i}/params/${name}`;
      if (p === undefined) add("C04", at, `"${node.type}" has no parameter "${name}"`);
      else {
        const why = refuse(p, value);
        if (why !== undefined) add("C04", at, why);
      }
    }
  }
  const edits = (spec as { allowed_edits?: unknown }).allowed_edits;
  if (Array.isArray(edits)) {
    for (const [i, edit] of (
      edits as Array<{ node: string; param: string; min?: number; max?: number }>
    ).entries()) {
      const entry = typeOf.get(edit.node);
      if (entry === undefined) continue; // an unknown node is C13's, an unknown type was reported above
      const p = entry.parameters.find((q) => q.id === edit.param);
      const at = `/allowed_edits/${i}`;
      if (p === undefined) {
        add("C04", `${at}/param`, `"${entry.id}" has no parameter "${edit.param}"`);
        continue;
      }
      for (const bound of ["min", "max"] as const) {
        const value = edit[bound];
        if (value === undefined) continue;
        const why = refuse(p, value);
        if (why !== undefined) add("C04", `${at}/${bound}`, `the ${bound} of an edit ${why}`);
      }
    }
  }
  return problems;
}
