import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const entry = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
const doc = readFileSync(new URL("../../../docs/api.md", import.meta.url), "utf8");

/** Every name in an `export { ... } from` block of the entry point. */
function exportedNames(source: string): string[] {
  const names: string[] = [];
  for (const block of source.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) {
    for (const part of (block[1] as string).split(",")) {
      const name = part.trim().replace(/^type\s+/, "");
      if (name !== "") names.push(name);
    }
  }
  return names;
}

test("docs/api.md lists every export of the engine entry point, and nothing else", () => {
  const exported = exportedNames(entry);
  expect(exported.length).toBeGreaterThan(20);
  const documented = new Set<string>();
  for (const match of doc.matchAll(/`([A-Za-z][A-Za-z0-9]*)(?:\(|`|,)/g)) {
    documented.add(match[1] as string);
  }
  const undocumented = exported.filter((name) => !documented.has(name));
  expect(undocumented).toEqual([]);
  // Names in the tables that the entry point does not export (a stale row).
  const exportSet = new Set(exported);
  const inTables = [...doc.matchAll(/^\| `([A-Za-z][A-Za-z0-9]*)/gm)].map((m) => m[1] as string);
  expect(inTables.filter((name) => !exportSet.has(name))).toEqual([]);
});
