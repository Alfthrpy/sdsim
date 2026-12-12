import type { ReactElement, ReactNode } from "react";
import type { Concept } from "../content.ts";
import { isDone, isStarted, stepHref, stepsOf, type Step } from "../progress.ts";
import type { ConceptProgress } from "../store.ts";
import { S } from "../strings.ts";

/** Kicker, title and the concept's step chips (read, quiz, lab), shared by the three concept pages. */
export function ConceptHead(props: {
  concept: Concept;
  p: ConceptProgress | undefined;
  here: Step;
  kicker: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  const { concept, p, here } = props;
  return (
    <header className="chead">
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {props.kicker}
      </div>
      <h1>{props.title ?? concept.title}</h1>
      {props.children}
      <nav className="steps" aria-label={S.stepsNav}>
        {stepsOf(concept).map((s) => {
          const state = isDone(concept, p, s) ? "d" : isStarted(concept, p, s) ? "half" : "";
          const word = state === "d" ? S.list.done : state === "half" ? S.list.started : "";
          return (
            <a
              key={s}
              href={stepHref(concept, s, p)}
              className={state || undefined}
              aria-label={word ? `${S.steps[s]}, ${word}` : undefined}
              aria-current={s === here ? "step" : undefined}
            >
              <i aria-hidden="true" />
              {S.steps[s]}
            </a>
          );
        })}
      </nav>
    </header>
  );
}
