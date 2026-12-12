import strings from "./content/i18n.json";

const table = strings as Record<string, string>;

/** A contract string (contract/i18n/id.yaml), with `{name}` placeholders filled from `vars`. */
export function t(key: string, vars: Record<string, string | number> = {}): string {
  const s = table[key];
  if (s === undefined) throw new Error(`missing string ${key}`);
  return s.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? `{${k}}`));
}

const nf = new Intl.NumberFormat("id-ID");
const nf1 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

export const num = (n: number): string => nf.format(Math.round(n));
export const num1 = (n: number): string => nf1.format(n);
export const pct = (fraction: number, digits = 0): string =>
  `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(fraction * 100)}%`;
export const ms = (v: number): string => (v >= 1000 ? `${num1(v / 1000)} s` : `${num(v)} ms`);
