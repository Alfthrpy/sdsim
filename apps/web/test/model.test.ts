import { describe, expect, test } from "vitest";
import { RunSession, type FromEngine } from "@sdsim/engine";
import { parse } from "yaml";
import { readFileSync } from "node:fs";
import { allowedEdits, factory } from "../src/sim/model.ts";
import { passes } from "../src/sim/passes.ts";
import type { Edit, LabSpec, Recording } from "../src/sim/types.ts";

const spec = parse(
  readFileSync(
    new URL("../../../contract/fixtures/valid/caching-basics.yaml", import.meta.url),
    "utf8",
  ),
) as LabSpec;

function run(edits: readonly Edit[], seed = 1): { rec: Recording; hash: string } {
  let done: FromEngine<null, Recording> | undefined;
  const session = new RunSession<LabSpec, Edit, null, Recording>(factory, (m) => {
    if (m.type === "result" || m.type === "error") done = m;
  });
  session.handle({ type: "init", spec, seed });
  if (edits.length > 0) session.handle({ type: "edit", changes: edits });
  session.runToEnd("skip");
  if (done?.type !== "result" || done.result === undefined) throw new Error(JSON.stringify(done));
  return { rec: done.result, hash: done.logHash };
}

const allPass = (rec: Recording): boolean =>
  spec.targets.every((t) => passes(t, rec.targets[t.id] ?? Number.NaN));

describe("caching-basics in the web app's model", () => {
  test("the baseline keeps the database busy above the target, and records every second", () => {
    const { rec } = run([]);
    expect(rec.endTime).toBe(600);
    expect(rec.nodes["db"]?.utilization).toHaveLength(600);
    expect(rec.targets["db-load"]).toBeGreaterThan(0.6);
    expect(allPass(rec)).toBe(false);
  });

  test("the reference solution passes on seed 1", () => {
    const reference: Edit[] = [
      { node: "cache", param: "capacity_pct", value: 20 },
      { node: "cache", param: "ttl_s", value: 300 },
    ];
    const { rec } = run(reference);
    expect(rec.targets["db-load"]).toBeLessThan(0.6);
    expect(allPass(rec)).toBe(true);
  });

  test("a long TTL without capacity does not help (wrong answer 1)", () => {
    const { rec } = run([{ node: "cache", param: "ttl_s", value: 600 }]);
    expect(allPass(rec)).toBe(false);
  });

  test("the same seed and edits give the same event log", () => {
    const edits: Edit[] = [{ node: "cache", param: "capacity_pct", value: 10 }];
    expect(run(edits, 3).hash).toBe(run(edits, 3).hash);
  });

  test("edits outside allowed_edits are dropped and values are clamped", () => {
    expect(
      allowedEdits(spec, [
        { node: "db", param: "pool", value: 64 },
        { node: "cache", param: "capacity_pct", value: 90 },
      ]),
    ).toEqual([{ node: "cache", param: "capacity_pct", value: 50 }]);
  });
});
