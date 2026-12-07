import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const entry = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
const doc = readFileSync(new URL("../../../docs/api.md", import.meta.url), "utf8");

/** Every name in an `export { ... }` block of the entry point; `export *` and other forms are refused. */
function exportedNames(source: string): string[] {
  expect(source).not.toMatch(/export\s+(\*|const|function|class|let|var|default)/);
  const names: string[] = [];
  for (const block of source.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) {
    for (const part of (block[1] as string).split(",")) {
      const name = part.trim().replace(/^type\s+/, "");
      if (name !== "") names.push(name);
    }
  }
  return names;
}

test("docs/api.md has a table row for every export of the engine entry point, and no other rows", () => {
  const exported = exportedNames(entry);
  expect(exported.length).toBeGreaterThan(20);
  // A row documents the names in its first cell: | `A`, `B(x)` | what | used by |
  const documented = new Set<string>();
  for (const row of doc.matchAll(/^\|([^|\n]+)\|/gm)) {
    for (const match of (row[1] as string).matchAll(/`([A-Za-z][A-Za-z0-9_]*)/g)) {
      documented.add(match[1] as string);
    }
  }
  expect(exported.filter((name) => !documented.has(name))).toEqual([]);
  const exportSet = new Set(exported);
  expect([...documented].filter((name) => !exportSet.has(name))).toEqual([]);
});
