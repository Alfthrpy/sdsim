import { useSyncExternalStore } from "react";

/** What one concept's learner has done. Saved in this browser only (no accounts). */
export interface ConceptProgress {
  /** Highest section index reached in the reader. */
  sec?: number;
  read?: boolean;
  /** Question ids answered at least once, and those answered right the last time. */
  qa?: string[];
  qr?: string[];
  lab?: { attempts: number; passed: boolean; hints: number; value?: Record<string, number> };
}

export interface Progress {
  v: 1;
  concepts: Record<string, ConceptProgress>;
  /** The last place the learner was, as a route. */
  last?: string;
  savedAt?: number;
}

const KEY = "sdlab.progress.v1";
const empty = (): Progress => ({ v: 1, concepts: {} });

function load(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return empty();
    const parsed = JSON.parse(raw) as Progress;
    const ok =
      parsed?.v === 1 &&
      typeof parsed.concepts === "object" &&
      parsed.concepts !== null &&
      !Array.isArray(parsed.concepts);
    return ok ? parsed : empty();
  } catch {
    return empty();
  }
}

let state: Progress = typeof localStorage === "undefined" ? empty() : load();
const listeners = new Set<() => void>();
let storable = true;

function commit(next: Progress): void {
  state = { ...next, savedAt: Date.now() };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    storable = true;
  } catch {
    storable = false; // private mode or a full disk: progress lives until the tab closes
  }
  for (const l of listeners) l();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    state = load();
    for (const l of listeners) l();
  });
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useProgress = (): Progress =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
export const canStore = (): boolean => storable;

export function updateConcept(id: string, change: (p: ConceptProgress) => ConceptProgress): void {
  const before = state.concepts[id] ?? {};
  commit({ ...state, concepts: { ...state.concepts, [id]: change(before) } });
}

export function setLast(route: string): void {
  if (state.last === route) return;
  commit({ ...state, last: route });
}

export function resetProgress(): void {
  commit(empty());
}

export function exportProgress(): string {
  return JSON.stringify(state);
}
