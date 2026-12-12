import { concepts, type Concept } from "./content.ts";
import { href, type Route } from "./router.ts";
import type { ConceptProgress, Progress } from "./store.ts";

/** Steps of a concept, in order: read, quiz, and lab when the concept has a lab that runs. */
export type Step = "read" | "quiz" | "lab";

export const stepsOf = (c: Concept): Step[] => (c.lab ? ["read", "quiz", "lab"] : ["read", "quiz"]);

/** Questions of this concept answered at least once (ids no longer in the content are ignored). */
export const answered = (c: Concept, p: ConceptProgress | undefined): number =>
  c.questions.filter((q) => p?.qa?.includes(q.id) === true).length;

export const right = (c: Concept, p: ConceptProgress | undefined): number =>
  c.questions.filter((q) => p?.qr?.includes(q.id) === true).length;

export function isDone(c: Concept, p: ConceptProgress | undefined, step: Step): boolean {
  if (step === "read") return p?.read === true;
  if (step === "quiz") return c.questions.length > 0 && answered(c, p) >= c.questions.length;
  return p?.lab?.passed === true;
}

/** A step begun but not finished: part of the reader, some questions, or a lab attempt. */
export function isStarted(c: Concept, p: ConceptProgress | undefined, step: Step): boolean {
  if (isDone(c, p, step)) return false;
  if (step === "read") return (p?.sec ?? 0) > 0;
  if (step === "quiz") return answered(c, p) > 0;
  return (p?.lab?.attempts ?? 0) > 0;
}

export const nextStepOf = (c: Concept, p: ConceptProgress | undefined): Step | null =>
  stepsOf(c).find((s) => !isDone(c, p, s)) ?? null;

export const conceptDone = (c: Concept, p: ConceptProgress | undefined): boolean =>
  nextStepOf(c, p) === null;

export const routeOf = (c: Concept, step: Step, p?: ConceptProgress): Route =>
  step === "read"
    ? {
        name: "read",
        id: c.id,
        section: p?.read !== true && (p?.sec ?? 0) > 0 ? p?.sec : undefined,
      }
    : step === "quiz"
      ? { name: "quiz", id: c.id }
      : { name: "lab", id: c.id };

export const stepHref = (c: Concept, step: Step, p?: ConceptProgress): string =>
  href(routeOf(c, step, p));

/** The first concept, in unit order, with a step left; null when the whole unit is done. */
export function unitNext(progress: Progress): { concept: Concept; step: Step } | null {
  for (const c of concepts) {
    const step = nextStepOf(c, progress.concepts[c.id]);
    if (step !== null) return { concept: c, step };
  }
  return null;
}

export function unitCounts(progress: Progress): {
  conceptsDone: number;
  steps: number;
  stepsDone: number;
} {
  let conceptsDone = 0;
  let steps = 0;
  let stepsDone = 0;
  for (const c of concepts) {
    const p = progress.concepts[c.id];
    for (const s of stepsOf(c)) {
      steps += 1;
      if (isDone(c, p, s)) stepsDone += 1;
    }
    if (conceptDone(c, p)) conceptsDone += 1;
  }
  return { conceptsDone, steps, stepsDone };
}
