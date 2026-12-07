import type { ComponentDescriptor, Parameter, ParamValue, ResolvedParams } from "./descriptor.ts";
import type { Problem } from "./problems.ts";

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/; // the schema's `kebab`
const SNAKE = /^[a-z][a-z0-9_]*$/;
const LABEL = /^[a-z][a-z0-9]*(\.[a-z0-9-]+)+$/;
const EVIDENCE = /^V(1|3|4|10)\.[a-z0-9][a-z0-9.-]*$/;
const ASSUMPTION = /^A-[A-Z][0-9]+$/;
const UNITS = new Set(["fraction", "ms", "s", "rps", "count", "percent", "none"]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The honesty rules of PLAN 9.3 that the schema also states; a module written in TypeScript skips the schema. */
function checkHonesty(honesty: unknown, problems: Problem[]): void {
  if (!isObject(honesty)) {
    problems.push({ rule: "D09", path: "honesty", message: "must be an object" });
    return;
  }
  const { label, evidence, assumption } = honesty;
  if (label === "modeled") {
    if (!Array.isArray(evidence) || evidence.length === 0) {
      problems.push({
        rule: "D07",
        path: "honesty.evidence",
        message: "modeled needs evidence ids",
      });
    } else {
      evidence.forEach((id: unknown, i) => {
        if (typeof id !== "string" || !EVIDENCE.test(id)) {
          problems.push({
            rule: "D07",
            path: `honesty.evidence[${i}]`,
            message: `${JSON.stringify(id)} is not a V1, V3, V4 or V10 check id`,
          });
        }
      });
    }
    if (assumption !== undefined) {
      problems.push({
        rule: "D08",
        path: "honesty.assumption",
        message: "modeled carries no assumption",
      });
    }
  } else if (label === "illustrative") {
    if (typeof assumption !== "string" || !ASSUMPTION.test(assumption)) {
      problems.push({
        rule: "D08",
        path: "honesty.assumption",
        message: "illustrative needs an assumption id such as A-M1",
      });
    }
    if (evidence !== undefined) {
      problems.push({
        rule: "D07",
        path: "honesty.evidence",
        message: "illustrative carries no evidence",
      });
    }
  } else if (label === "not-modeled") {
    if (evidence !== undefined || assumption !== undefined) {
      problems.push({
        rule: "D08",
        path: "honesty",
        message: "not-modeled carries no evidence or assumption",
      });
    }
  } else {
    problems.push({
      rule: "D07",
      path: "honesty.label",
      message: `unknown label ${JSON.stringify(label)}`,
    });
  }
}

function checkLabelAndUnit(
  entry: Record<string, unknown>,
  path: string,
  problems: Problem[],
): void {
  if (typeof entry["label_key"] !== "string" || !LABEL.test(entry["label_key"])) {
    problems.push({
      rule: "D09",
      path: `${path}.label_key`,
      message: "must look like group.kebab-id",
    });
  }
  if (typeof entry["unit"] !== "string" || !UNITS.has(entry["unit"])) {
    problems.push({
      rule: "D09",
      path: `${path}.unit`,
      message: "must be one of the catalog units",
    });
  }
}

function checkParameter(parameter: unknown, path: string, problems: Problem[]): void {
  if (!isObject(parameter)) {
    problems.push({ rule: "D09", path, message: "must be an object" });
    return;
  }
  if (typeof parameter["id"] !== "string" || !SNAKE.test(parameter["id"])) {
    problems.push({
      rule: "D01",
      path: `${path}.id`,
      message: `${JSON.stringify(parameter["id"])} is not a snake_case id`,
    });
  }
  checkLabelAndUnit(parameter, path, problems);
  const { kind, min, max } = parameter;
  const value = parameter["default"];
  if (kind === "number" || kind === "integer") {
    const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
    for (const field of ["min", "max", "default"] as const) {
      if (!finite(parameter[field])) {
        problems.push({
          rule: "D09",
          path: `${path}.${field}`,
          message: `${field} must be a finite number`,
        });
      } else if (kind === "integer" && !Number.isInteger(parameter[field])) {
        problems.push({
          rule: "D03",
          path: `${path}.${field}`,
          message: `${field} must be an integer`,
        });
      }
    }
    if (finite(min) && finite(max) && finite(value)) {
      if (min > max) {
        problems.push({ rule: "D02", path, message: `min ${min} is above max ${max}` });
      } else if (value < min || value > max) {
        problems.push({
          rule: "D03",
          path: `${path}.default`,
          message: `default ${value} is outside [${min}, ${max}]`,
        });
      }
    }
    const step = parameter["step"];
    if (step !== undefined && !(finite(step) && step > 0)) {
      problems.push({
        rule: "D09",
        path: `${path}.step`,
        message: "step must be a number above 0",
      });
    }
  } else if (kind === "enum") {
    const values = parameter["values"];
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      values.some((v) => typeof v !== "string")
    ) {
      problems.push({
        rule: "D09",
        path: `${path}.values`,
        message: "needs a non-empty list of strings",
      });
    } else {
      if (new Set(values).size !== values.length) {
        problems.push({ rule: "D09", path: `${path}.values`, message: "values must be unique" });
      }
      if (!values.includes(value)) {
        problems.push({
          rule: "D03",
          path: `${path}.default`,
          message: `default ${JSON.stringify(value)} is not one of the values`,
        });
      }
    }
  } else if (kind === "boolean") {
    if (typeof value !== "boolean") {
      problems.push({
        rule: "D03",
        path: `${path}.default`,
        message: "default must be true or false",
      });
    }
  } else {
    problems.push({
      rule: "D09",
      path: `${path}.kind`,
      message: "must be number, integer, enum or boolean",
    });
  }
}

/**
 * The descriptor checks that JSON Schema cannot express, plus the schema's own structure so that a
 * module written in TypeScript or loaded from JSON gets problems instead of a crash (see
 * `contract/descriptor.schema.json` and the engine-local rules D01 to D09 in `contract/RULES.md`):
 * ids well formed and unique, min not above max, default inside the range or the enum, the honesty
 * block, at least one metric. It does not check that an evidence id names a test that exists: the
 * catalog build does (PLAN 9.3). Returns every finding.
 */
export function checkDescriptor(descriptor: ComponentDescriptor): Problem[] {
  const problems: Problem[] = [];
  const loose: unknown = descriptor;
  if (!isObject(loose)) {
    return [{ rule: "D09", path: "", message: "a descriptor must be an object" }];
  }
  if (loose["kind"] !== "component") {
    problems.push({ rule: "D09", path: "kind", message: 'must be "component"' });
  }
  if (typeof loose["id"] !== "string" || !KEBAB.test(loose["id"])) {
    problems.push({
      rule: "D01",
      path: "id",
      message: `${JSON.stringify(loose["id"])} is not a kebab-case id`,
    });
  }
  if (typeof loose["label_key"] !== "string" || !LABEL.test(loose["label_key"])) {
    problems.push({ rule: "D09", path: "label_key", message: "must look like group.kebab-id" });
  }
  checkHonesty(loose["honesty"], problems);

  const seenParams = new Set<string>();
  if (Array.isArray(loose["parameters"])) {
    loose["parameters"].forEach((parameter: unknown, i) => {
      const path = `parameters[${i}]`;
      checkParameter(parameter, path, problems);
      const id = isObject(parameter) ? parameter["id"] : undefined;
      if (typeof id === "string") {
        if (seenParams.has(id)) {
          problems.push({
            rule: "D04",
            path: `${path}.id`,
            message: `duplicate parameter id "${id}"`,
          });
        }
        seenParams.add(id);
      }
    });
  } else {
    problems.push({ rule: "D09", path: "parameters", message: "must be a list" });
  }

  const seenMetrics = new Set<string>();
  if (Array.isArray(loose["metrics"]) && loose["metrics"].length > 0) {
    loose["metrics"].forEach((metric: unknown, i) => {
      const path = `metrics[${i}]`;
      if (!isObject(metric)) {
        problems.push({ rule: "D09", path, message: "must be an object" });
        return;
      }
      const id = metric["id"];
      if (typeof id !== "string" || !SNAKE.test(id)) {
        problems.push({
          rule: "D01",
          path: `${path}.id`,
          message: `${JSON.stringify(id)} is not a snake_case id`,
        });
      } else {
        if (seenMetrics.has(id)) {
          problems.push({
            rule: "D05",
            path: `${path}.id`,
            message: `duplicate metric id "${id}"`,
          });
        }
        seenMetrics.add(id);
      }
      checkLabelAndUnit(metric, path, problems);
      const aggregates = metric["aggregates"];
      if (!Array.isArray(aggregates) || aggregates.length === 0) {
        problems.push({
          rule: "D09",
          path: `${path}.aggregates`,
          message: "needs at least one aggregate",
        });
      }
    });
  } else {
    problems.push({
      rule: "D09",
      path: "metrics",
      message: "needs a list with at least one metric",
    });
  }
  return problems;
}

function checkValue(
  parameter: Parameter,
  value: unknown,
  path: string,
  problems: Problem[],
): value is ParamValue {
  switch (parameter.kind) {
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        problems.push({ rule: "C04", path, message: "must be a finite number" });
        return false;
      }
      if (parameter.kind === "integer" && !Number.isInteger(value)) {
        problems.push({ rule: "C04", path, message: "must be an integer" });
        return false;
      }
      if (value < parameter.min || value > parameter.max) {
        problems.push({
          rule: "C04",
          path,
          message: `${value} is outside [${parameter.min}, ${parameter.max}]`,
        });
        return false;
      }
      return true;
    }
    case "enum":
      if (typeof value !== "string" || !parameter.values.includes(value)) {
        problems.push({
          rule: "C04",
          path,
          message: `must be one of: ${parameter.values.join(", ")}`,
        });
        return false;
      }
      return true;
    case "boolean":
      if (typeof value !== "boolean") {
        problems.push({ rule: "C04", path, message: "must be true or false" });
        return false;
      }
      return true;
  }
}

/**
 * Check `given` against the descriptor and fill in defaults (C13 unknown parameter, C04 out of range).
 * Values are never clamped: a bad value is a problem. Returns the problems, or the resolved values.
 */
export function resolveParams(
  descriptor: ComponentDescriptor,
  given: Readonly<Record<string, unknown>>,
): { readonly problems: Problem[] } | { readonly problems: []; readonly values: ResolvedParams } {
  const problems: Problem[] = [];
  if (!isObject(given)) {
    return {
      problems: [{ rule: "C04", path: "params", message: "must be an object of parameter values" }],
    };
  }
  const known = new Map(descriptor.parameters.map((p) => [p.id, p]));
  const values: Record<string, ParamValue> = {};
  for (const id of Object.keys(given)) {
    if (!known.has(id)) {
      problems.push({
        rule: "C13",
        path: `params.${id}`,
        message: `"${descriptor.id}" has no parameter "${id}"`,
      });
    }
  }
  for (const parameter of descriptor.parameters) {
    if (!Object.hasOwn(given, parameter.id)) {
      values[parameter.id] = parameter.default;
    } else if (checkValue(parameter, given[parameter.id], `params.${parameter.id}`, problems)) {
      values[parameter.id] = given[parameter.id] as ParamValue;
    }
  }
  return problems.length > 0 ? { problems } : { problems: [], values };
}
