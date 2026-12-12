import { expect, test, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

// uPlot draws on a canvas and needs a DOM; the smoke render only checks that the pages build their markup
// from the lab spec and the contract strings without throwing.
vi.mock("uplot", () => ({ default: class {} }));
vi.mock("uplot/dist/uPlot.min.css", () => ({}));

test("the lab list and the caching lab render their first screen", async () => {
  Object.assign(globalThis, { Worker: class {} });
  const { Home } = await import("../src/ui/Home.tsx");
  const { LabPage } = await import("../src/ui/LabPage.tsx");
  const { LABS } = await import("../src/labs.ts");
  const lab = LABS[0];
  if (lab === undefined) throw new Error("no lab");
  expect(renderToString(createElement(Home))).toContain(`href="#${lab.slug}"`);
  const html = renderToString(createElement(LabPage, { lab }));
  expect(html).toContain(lab.spec.title);
  // Chrome strings come from contract/i18n/id.yaml: no raw key may reach the page.
  expect(html).not.toMatch(/>(ui|param|component|metric)\.[a-z-.]+</);
});
