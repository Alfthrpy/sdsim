import data from "./content/unit0.json";

export type Block =
  | { t: "html"; html: string }
  | {
      t: "seq";
      parts: Array<{ k: string; n: string }>;
      msgs: Array<{ a: string; b: string; ret: boolean; text: string }>;
    }
  | { t: "flow"; user: string; app: string; db: string; machine: string };

export interface Section {
  title: string;
  blocks: Block[];
}

export interface Source {
  id: string;
  title: string;
  publisher?: string;
  url?: string;
}

export type Question =
  | {
      id: string;
      type: "mcq";
      prompt: string;
      options: string[];
      answer: number;
      explanation: string;
    }
  | {
      id: string;
      type: "multi";
      prompt: string;
      options: string[];
      answer: number[];
      explanation: string;
    }
  | {
      id: string;
      type: "order";
      prompt: string;
      options: string[];
      answer: number[];
      explanation: string;
    }
  | {
      id: string;
      type: "match";
      prompt: string;
      pairs: Array<[string, string]>;
      explanation: string;
    }
  | {
      id: string;
      type: "estimate";
      prompt: string;
      unit: string;
      answer: { min: number; max: number };
      explanation: string;
    };

export interface Target {
  id: string;
  metric: string;
  node?: string;
  window: { from_s: number; to_s: number };
  aggregate: string;
  op: string;
  value: number;
  feedback_fail: string;
  feedback_pass: string;
}

export interface LabSpec {
  id: string;
  title: string;
  goal: string;
  duration_min: number;
  illustrative: boolean;
  illustrative_note?: string;
  topology: {
    nodes: Array<{ id: string; type: string; params: Record<string, number | string> }>;
    edges: Array<[string, string]>;
  };
  traffic: { read_share?: number; schedule: Array<{ at_s: number; rate: number }> };
  allowed_edits: Array<{ node: string; param: string; min: number; max: number }>;
  targets: Target[];
  structural_rules: Array<{
    id: string;
    predicate: string;
    args: { node: string; param: string; min?: number; max?: number };
    feedback_fail: string;
    feedback_pass: string;
  }>;
  hints: Array<{ tier: number; text: string }>;
  reference_solution: Array<{ node: string; param: string; value: number }>;
  wrong_answers: Array<{
    edits: Array<{ node: string; param: string; value: number }>;
    reason: string;
  }>;
  debrief: string;
}

export interface Concept {
  id: string;
  title: string;
  prerequisites: string[];
  objectives: string[];
  sections: Section[];
  sources: Source[];
  attribution: string | null;
  questions: Question[];
  lab: LabSpec | null;
}

/** Labs the engine can run today. The other Unit 0 lab specs need parameters the catalog does not have (OD-5). */
const LIVE_LABS = new Set(["single-machine-limits-lab"]);

const raw = data as unknown as { commit: string; concepts: Concept[] };

export const concepts: Concept[] = raw.concepts.map((c) => ({
  ...c,
  lab: c.lab !== null && LIVE_LABS.has(c.lab.id) ? c.lab : null,
}));

export const contentCommit = raw.commit;

export const conceptById = (id: string): Concept | undefined => concepts.find((c) => c.id === id);

export const conceptNumber = (id: string): string =>
  String(concepts.findIndex((c) => c.id === id) + 1).padStart(2, "0");
