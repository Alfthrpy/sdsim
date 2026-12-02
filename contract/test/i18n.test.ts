import { readFileSync } from "node:fs";
import { parseDocument } from "yaml";
import { describe, expect, test } from "vitest";
import { loadYaml } from "../src/index.ts";
import descriptorSchema from "../descriptor.schema.json";

const source = readFileSync(new URL("../i18n/id.yaml", import.meta.url), "utf8");
const doc = loadYaml(source) as Record<string, unknown>;
const keys = Object.keys(doc);

// The key shape a descriptor's label_key must have, read from the schema so the two cannot drift apart.
const keyPattern = new RegExp(
  (descriptorSchema as { $defs: { label: { pattern: string } } }).$defs.label.pattern,
);
const placeholder = /\{([^{}]*)\}/g;
const placeholderName = /^[a-z][a-z0-9_]*$/;

function ids(group: string): string[] {
  return keys.filter((k) => k.startsWith(`${group}.`)).map((k) => k.slice(group.length + 1));
}

describe("contract/i18n/id.yaml format", () => {
  test("is a flat map of keys to strings", () => {
    expect(doc !== null && typeof doc === "object" && !Array.isArray(doc)).toBe(true);
    for (const [k, v] of Object.entries(doc)) {
      expect(typeof v, `${k} must be a string`).toBe("string");
    }
  });

  test("has no key written twice (the loader, like PyYAML, would keep only the last)", () => {
    // `yaml` rejects a duplicate key by default; `loadYaml` switches that off to read the way PyYAML does.
    const parsed = parseDocument(source, { version: "1.1" });
    expect(parsed.errors.map((e) => e.message)).toEqual([]);
  });

  test.each(keys.map((k) => [k] as const))("key %s fits the label_key pattern", (k) => {
    expect(keyPattern.test(k)).toBe(true);
  });

  test("every .explain and .description key has its parent key", () => {
    for (const k of keys) {
      const m = /^(.*)\.(explain|description)$/.exec(k);
      if (m) expect(keys, `${k} has no parent ${m[1]}`).toContain(m[1]);
    }
  });

  test("values are trimmed, non-empty, one line and without emoji", () => {
    for (const [k, v] of Object.entries(doc) as [string, string][]) {
      expect(v.length, `${k} is empty`).toBeGreaterThan(0);
      expect(v, `${k} has spaces at an end`).toBe(v.trim());
      expect(v, `${k} spans lines`).not.toMatch(/\n/);
      expect(v, `${k} has an emoji`).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  test("placeholders are well formed", () => {
    for (const [k, v] of Object.entries(doc) as [string, string][]) {
      for (const m of v.matchAll(placeholder)) {
        expect(placeholderName.test(m[1]!), `${k}: bad placeholder {${m[1]}}`).toBe(true);
      }
      expect(v.replace(placeholder, ""), `${k}: stray brace`).not.toMatch(/[{}]/);
    }
  });

  test("a placeholder is one the UI knows how to fill", () => {
    // Values the UI fills in: ui.* strings take these; mechanism.* strings take {node}, {other} and metric ids
    // (next test).
    const ui = new Set([
      "current",
      "total",
      "speed",
      "seed",
      "node",
      "state",
      "min",
      "max",
      "original",
      "metric",
      "aggregate",
      "value",
      "op",
      "target",
      "from",
      "to",
      "passed",
      "tier",
      "used",
      "attempts",
    ]);
    for (const k of keys.filter((key) => !key.startsWith("mechanism."))) {
      for (const m of (doc[k] as string).matchAll(placeholder)) {
        expect(ui.has(m[1]!), `${k}: {${m[1]}} is not a known placeholder`).toBe(true);
      }
    }
  });

  test("a mechanism template names only {node}, {other} or a metric of this file", () => {
    const metrics = new Set(ids("metric").map((id) => id.replaceAll("-", "_")));
    const allowed = new Set(["node", "other", ...metrics]);
    const templates = keys.filter((k) => k.startsWith("mechanism."));
    expect(templates.length).toBeGreaterThan(0);
    for (const k of templates) {
      for (const m of (doc[k] as string).matchAll(placeholder)) {
        expect(allowed.has(m[1]!), `${k}: {${m[1]}} is not a node or a metric`).toBe(true);
      }
    }
  });
});

describe("contract/i18n/id.yaml coverage", () => {
  const has = (group: string, wanted: string[]): void => {
    for (const id of wanted) expect(keys, `${group}.${id}`).toContain(`${group}.${id}`);
  };

  test("all 12 components of MP 4.3 are labelled", () => {
    has("component", [
      "client",
      "dns",
      "load-balancer",
      "api-server",
      "cache",
      "db",
      "queue",
      "worker",
      "object-storage",
      "cdn",
      "rate-limiter",
      "external-dependency",
    ]);
  });

  test("the four edge policies and the eight scenarios are labelled", () => {
    has("policy", ["timeout", "retry", "circuit-breaker", "idempotency-key"]);
    has("scenario", [
      "traffic-spike",
      "instance-crash",
      "slow-dependency",
      "dependency-errors",
      "cache-flush",
      "hot-key",
      "write-burst",
      "bad-deploy",
    ]);
  });

  test("every metric of MP 4.5, the latency ids and node_status are labelled", () => {
    has("metric", [
      "offered-rps",
      "throughput-rps",
      "goodput-rps",
      "error-rate",
      "attempt-error-rate",
      "latency-ms",
      "latency-p50",
      "latency-p95",
      "latency-p99",
      "utilization",
      "queue-length",
      "queue-age",
      "in-flight",
      "amplification",
      "cache-hit-ratio",
      "replica-lag",
      "stale-read-ratio",
      "duplicate-effects",
      "shed-rate",
      "breaker-open-time",
      "node-status",
    ]);
  });

  test("the aggregates and operators a lab target can use are labelled", () => {
    has("aggregate", ["mean", "max", "p99"]);
    has("ui.check", ["op-le", "op-ge", "op-lt", "op-gt"]);
  });

  test("units, honesty badges and node states are labelled, with a short explanation", () => {
    has("unit", ["ms", "s", "rps", "percent"]);
    has("honesty", ["modeled", "illustrative", "not-modeled"]);
    has("honesty", ["modeled.explain", "illustrative.explain", "not-modeled.explain"]);
    has("state", [
      "ok",
      "strained",
      "failing",
      "ok.explain",
      "strained.explain",
      "failing.explain",
    ]);
  });

  test("the parameters of the four lab specs in sdlab today are labelled", () => {
    has("param", [
      "timeout-ms",
      "retries",
      "instances",
      "threads",
      "service-ms",
      "mode",
      "capacity-pct",
      "ttl-s",
      "pool",
      "read-ms",
      "write-ms",
      "cores",
      "index-count",
    ]);
    has("traffic", ["rate", "read-share", "keys", "skew"]);
    has("value", ["look-aside", "read-through"]);
  });

  test("the chrome of the lab flow is present", () => {
    has("ui.step", ["case", "play", "tune", "check", "debrief"]);
    has("ui.case", ["goal", "symptom", "play-baseline"]);
    has("ui.play", ["play", "pause", "speed", "baseline", "your-design", "to-tune", "running"]);
    has("ui.tune", ["title", "open", "close", "reset"]);
    has("ui.check", ["run", "targets", "rules", "mechanism", "result-line", "pass", "fail"]);
    has("ui.hint", ["show", "title"]);
    has("ui.debrief", ["title", "locked"]);
    has("ui.error", ["generic", "run-failed"]);
  });
});
