import type { Target } from "./types.ts";

/** Whether `value` meets the target; NaN (nothing measured) never does. */
export function passes(target: Target, value: number): boolean {
  if (Number.isNaN(value)) return false;
  switch (target.op) {
    case "<=":
      return value <= target.value;
    case ">=":
      return value >= target.value;
    case "<":
      return value < target.value;
    case ">":
      return value > target.value;
  }
}
