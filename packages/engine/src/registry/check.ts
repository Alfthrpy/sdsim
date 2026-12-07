import type { ComponentDescriptor, Parameter, ParamValue, ResolvedParams } from "./descriptor.ts";
import type { Problem } from "./problems.ts";

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const SNAKE = /^[a-z][a-z0-9_]*$/;

function checkParameter(parameter: Parameter, path: string, problems: Problem[]): void {
  if (parameter.kind === "number" || parameter.kind === "integer") {
    if (parameter.min > parameter.max) {
      problems.push({
        rule: "D02",
        path,
        message: `min ${parameter.min} is above max ${parameter.max}`,
      });
    } else if (parameter.default < parameter.min || parameter.default > parameter.max) {
      problems.push({
        rule: "D03",
        path: `${path}.default`,
        message: `default ${parameter.default} is outside [${parameter.min}, ${parameter.max}]`,
      });
    }
    if (parameter.kind === "integer") {
      for (const field of ["min", "max", "default"] as const) {
        if (!Number.isInteger(parameter[field])) {
          problems.push({
            rule: "D03",
            path: `${path}.${field}`,
            message: `${field} must be an integer`,
          });
        }
      }
    }
  } else if (parameter.kind === "enum" && !parameter.values.includes(parameter.default)) {
    problems.push({
      rule: "D03",
      path: `${path}.default`,
      message: `default "${parameter.default}" is not one of the values`,
    });
  }
}

/**
 * The descriptor checks that JSON Schema cannot express (see `contract/descriptor.schema.json`): ids well
 * formed and unique, min not above max, default inside the range or the enum. Returns every finding.
 */
export function checkDescriptor(descriptor: ComponentDescriptor): Problem[] {
  const problems: Problem[] = [];
  if (!KEBAB.test(descriptor.id)) {
    problems.push({
      rule: "D01",
      path: "id",
      message: `"${descriptor.id}" is not a kebab-case id`,
    });
  }
  const seenParams = new Set<string>();
  descriptor.parameters.forEach((parameter, i) => {
    const path = `parameters[${i}]`;
    if (!SNAKE.test(parameter.id)) {
      problems.push({
        rule: "D01",
        path: `${path}.id`,
        message: `"${parameter.id}" is not a snake_case id`,
      });
    }
    if (seenParams.has(parameter.id)) {
      problems.push({
        rule: "D04",
        path: `${path}.id`,
        message: `duplicate parameter id "${parameter.id}"`,
      });
    }
    seenParams.add(parameter.id);
    checkParameter(parameter, path, problems);
  });
  const seenMetrics = new Set<string>();
  descriptor.metrics.forEach((metric, i) => {
    const path = `metrics[${i}]`;
    if (!SNAKE.test(metric.id)) {
      problems.push({
        rule: "D01",
        path: `${path}.id`,
        message: `"${metric.id}" is not a snake_case id`,
      });
    }
    if (seenMetrics.has(metric.id)) {
      problems.push({
        rule: "D05",
        path: `${path}.id`,
        message: `duplicate metric id "${metric.id}"`,
      });
    }
    seenMetrics.add(metric.id);
  });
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
 * Check `given` against the descriptor and fill in defaults (C03 unknown parameter, C04 out of range).
 * Values are never clamped: a bad value is a problem. Returns the problems, or the resolved values.
 */
export function resolveParams(
  descriptor: ComponentDescriptor,
  given: Readonly<Record<string, unknown>>,
): { readonly problems: Problem[] } | { readonly problems: []; readonly values: ResolvedParams } {
  const problems: Problem[] = [];
  const known = new Map(descriptor.parameters.map((p) => [p.id, p]));
  const values: Record<string, ParamValue> = {};
  for (const id of Object.keys(given)) {
    if (!known.has(id)) {
      problems.push({
        rule: "C03",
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
