import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { concepts } from "../src/content.ts";
import { Home } from "../src/pages/Home.tsx";
import { Lab } from "../src/pages/Lab.tsx";
import { ProgressPage } from "../src/pages/Progress.tsx";
import { Quiz } from "../src/pages/Quiz.tsx";
import { Reader } from "../src/pages/Reader.tsx";
import type { Progress } from "../src/store.ts";

const esc = (t: string): string =>
  t
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
const fresh: Progress = { v: 1, concepts: {} };
const html = (el: Parameters<typeof renderToString>[0]): string => renderToString(el);

describe("every page renders from the bundled content", () => {
  it("renders the home and progress pages", () => {
    expect(html(createElement(Home, { progress: fresh }))).toContain(concepts[0]?.title ?? "");
    expect(html(createElement(ProgressPage, { progress: fresh })).length).toBeGreaterThan(200);
  });

  it("renders every section of every concept and its quiz", () => {
    for (const concept of concepts) {
      concept.sections.forEach((s, section) => {
        const out = html(createElement(Reader, { concept, section, progress: fresh }));
        expect(out, `${concept.id} ${section}`).toContain(esc(s.title));
      });
      expect(html(createElement(Quiz, { concept, progress: fresh })).length).toBeGreaterThan(200);
    }
  });

  it("renders the lab before its first run", () => {
    for (const concept of concepts) {
      if (concept.lab === null) continue;
      const out = html(createElement(Lab, { concept, lab: concept.lab, progress: fresh }));
      expect(out.length).toBeGreaterThan(500);
    }
  });
});
