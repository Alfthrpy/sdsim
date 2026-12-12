import type { ReactElement } from "react";
import type { Concept } from "../content.ts";
import { isDone, stepsOf, type Step } from "../progress.ts";
import type { ConceptProgress } from "../store.ts";
import { S } from "../strings.ts";

/** One small square per step of a concept: filled when done, ringed when it is the unit's next step. */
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
  const label = steps
    .map((s) => `${S.steps[s]} ${isDone(concept, p, s) ? S.list.done : S.list.todo}`)
    .join(", ");
  return (
    <span className="pips" role="img" aria-label={label}>
      {steps.map((s) => (
        <i key={s} className={isDone(concept, p, s) ? "d" : next === s ? "nx" : ""} />
      ))}
    </span>
  );
}
