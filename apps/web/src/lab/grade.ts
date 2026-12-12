import type { LabSpec } from "../content.ts";
import type { Edits, RunResult } from "./types.ts";

/** The engine-free half of grading, shared by the worker and the page: comparisons and structural rules. */

export const compare = (value: number, op: string, limit: number): boolean =>
  op === "<"
    ? value < limit
    : op === "<="
      ? value <= limit
      : op === ">"
        ? value > limit
        : value >= limit;

/** The value an edit has, or the spec's own value when the learner left it alone. */
export function editValue(spec: LabSpec, edits: Edits, node: string, param: string): number {
  return (
    edits[`${node}.${param}`] ??
    Number(spec.topology.nodes.find((n) => n.id === node)?.params[param])
  );
}

/** Each structural rule of the lab for these edits. Unit 0 uses `param-range` only; any other fails closed. */
export function rulesHold(spec: LabSpec, edits: Edits): Array<{ id: string; pass: boolean }> {
  return spec.structural_rules.map((r) => {
    if (r.predicate !== "param-range") return { id: r.id, pass: false };
    const v = editValue(spec, edits, r.args.node, r.args.param);
    const pass =
      Number.isFinite(v) &&
      (r.args.min === undefined || v >= r.args.min) &&
      (r.args.max === undefined || v <= r.args.max);
    return { id: r.id, pass };
  });
}

export const rulesPass = (spec: LabSpec, edits: Edits): boolean =>
  rulesHold(spec, edits).every((r) => r.pass);

/** A design passes when every graded seed meets every target and every structural rule holds. */
export const labPassed = (spec: LabSpec, result: RunResult, seeds: number): boolean =>
  result.passed === seeds && rulesPass(spec, result.edits);
