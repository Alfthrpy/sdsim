// Learner-facing chrome comes from the contract's Indonesian strings (contract/i18n/id.yaml); nothing the
// learner reads is hard-coded here. Lab text (title, goal, feedback, hints, debrief) comes from the lab spec.
import { parse } from "yaml";
import raw from "../../../contract/i18n/id.yaml?raw";

const strings = parse(raw) as Record<string, string>;

/** The string for `key` with `{name}` placeholders filled; the key itself if it is missing (visible in review). */
export function t(key: string, vars: Readonly<Record<string, string | number>> = {}): string {
  const template = strings[key];
  if (template === undefined) return key;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

const kebab = (id: string): string => id.replaceAll("_", "-");
export const componentLabel = (type: string): string => t(`component.${kebab(type)}`);
export const paramLabel = (param: string): string => t(`param.${kebab(param)}`);
export const paramHelp = (param: string): string | undefined => {
  const s = t(`param.${kebab(param)}.description`);
  return s.startsWith("param.") ? undefined : s;
};
export const metricLabel = (metric: string): string => t(`metric.${kebab(metric)}`);

const percent = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

/** A metric value as the learner reads it: fractions as percentages, ms and rps with their unit. */
export function formatMetric(metric: string, value: number): string {
  if (Number.isNaN(value)) return "–";
  if (metric === "utilization" || metric.endsWith("_rate") || metric.endsWith("_ratio"))
    return percent.format(value);
  if (metric.startsWith("latency")) return `${decimal.format(value)} ms`;
  if (metric.endsWith("_rps")) return `${decimal.format(value)} req/s`;
  return decimal.format(value);
}

/** A parameter value with its unit (capacity in percent, TTL in seconds). */
export function formatParam(param: string, value: number): string {
  if (param.endsWith("_pct")) return `${decimal.format(value)}%`;
  if (param.endsWith("_s")) return `${decimal.format(value)} s`;
  if (param.endsWith("_ms")) return `${decimal.format(value)} ms`;
  return decimal.format(value);
}

export const opLabel = (op: string): string =>
  t(
    {
      "<=": "ui.check.op-le",
      ">=": "ui.check.op-ge",
      "<": "ui.check.op-lt",
      ">": "ui.check.op-gt",
    }[op] ?? op,
  );
