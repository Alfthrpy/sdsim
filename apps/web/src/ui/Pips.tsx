import type { ReactElement } from "react";
import type { Concept } from "../content.ts";
import { isDone, isStarted, stepsOf, type Step } from "../progress.ts";
import type { ConceptProgress } from "../store.ts";
import { S } from "../strings.ts";

/**
 * One small square per step of a concept: filled when done, half filled when begun,
 * ringed when it is the unit's next step.
 */
export function Pips({
  concept,
  p,
  next,
}: {
  concept: Concept;
  p: ConceptProgress | undefined;
  next: Step | null;
}): ReactElement {
  const steps = stepsOf(concept);
  const state = (s: Step): "d" | "half" | "" =>
    isDone(concept, p, s) ? "d" : isStarted(concept, p, s) ? "half" : "";
  const word = { d: S.list.done, half: S.list.started, "": S.list.todo };
  const label = steps.map((s) => `${S.steps[s]} ${word[state(s)]}`).join(", ");
  return (
    <span className="pips" role="img" aria-label={label}>
      {steps.map((s) => (
        <i key={s} className={[state(s), next === s ? "nx" : ""].join(" ").trim() || undefined} />
      ))}
    </span>
  );
}
