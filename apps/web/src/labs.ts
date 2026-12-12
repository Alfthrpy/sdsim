// The labs the app offers. Until the content bundle (S-100) reads a pinned sdlab commit, the one lab is the
// contract's conformance copy of sdlab's `caching-basics` lab spec.
import { parse } from "yaml";
import cachingBasics from "../../../contract/fixtures/valid/caching-basics.yaml?raw";
import type { LabSpec } from "./sim/types.ts";

export interface LabEntry {
  /** Route name: `#<slug>`. */
  readonly slug: string;
  readonly spec: LabSpec;
}

export const LABS: readonly LabEntry[] = [
  { slug: "caching-basics", spec: parse(cachingBasics) as LabSpec },
];

export const findLab = (slug: string): LabEntry | undefined => LABS.find((l) => l.slug === slug);
