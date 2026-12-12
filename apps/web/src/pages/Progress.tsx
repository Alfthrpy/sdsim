import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { conceptNumber, concepts } from "../content.ts";
import {
  answered,
  isDone,
  isStarted,
  right,
  stepHref,
  nextStepOf,
  unitCounts,
} from "../progress.ts";
import { href } from "../router.ts";
import { exportProgress, resetProgress, type Progress } from "../store.ts";
import { S } from "../strings.ts";

export function ProgressPage({ progress }: { progress: Progress }): ReactElement {
  const counts = unitCounts(progress);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ maxWidth: 860 }}>
      <div className="hero">
        <div className="hero-text">
          <div className="k">{S.unit}</div>
          <h1>{S.progress.title}</h1>
          <p className="dim">{S.progress.lead}</p>
        </div>
        <div className="figs">
          <div className="fig">
            <b>
              {counts.conceptsDone}/{concepts.length}
            </b>
            <span>{S.figConcepts}</span>
          </div>
          <div className="fig">
            <b>
              {counts.stepsDone}/{counts.steps}
            </b>
            <span>{S.figSteps}</span>
          </div>
        </div>
      </div>
      <div className="panel plist">
        {concepts.map((c) => {
          const p = progress.concepts[c.id];
          const step = nextStepOf(c, p);
          const readN = p?.read === true ? c.sections.length : p?.sec !== undefined ? p.sec + 1 : 0;
          const kinds =
            c.lab !== null ? (["read", "quiz", "lab"] as const) : (["read", "quiz"] as const);
          const doneN = kinds.filter((k) => isDone(c, p, k)).length;
          return (
            <a
              key={c.id}
              className="prow"
              href={step === null ? href({ name: "read", id: c.id }) : stepHref(c, step, p)}
            >
              <span
                className={step === null ? "mono" : "mono dim"}
                style={{ color: step === null ? "var(--ok)" : undefined }}
              >
                {conceptNumber(c.id)}
              </span>
              <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontWeight: 500 }}>{c.title}</span>
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span className={isDone(c, p, "read") ? "tag ok" : "tag"}>
                    {S.steps.read} {S.progress.readOf(readN, c.sections.length)}
                  </span>
                  <span className={isDone(c, p, "quiz") ? "tag ok" : "tag"}>
                    {S.steps.quiz}{" "}
                    {S.progress.quizOf(answered(c, p), c.questions.length, right(c, p))}
                  </span>
                  {c.lab !== null && (
                    <span className={isDone(c, p, "lab") ? "tag ok" : "tag"}>
                      {S.steps.lab}{" "}
                      {p?.lab?.passed === true
                        ? S.progress.labPassed
                        : S.progress.labAttempts(p?.lab?.attempts ?? 0)}
                    </span>
                  )}
                </span>
              </span>
              <span
                className="psteps"
                role="img"
                aria-label={S.progress.stepsOf(doneN, kinds.length)}
              >
                {kinds.map((k) => (
                  <i
                    key={k}
                    className={isDone(c, p, k) ? "on" : isStarted(c, p, k) ? "half" : undefined}
                  />
                ))}
              </span>
            </a>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 20, flexWrap: "wrap" }}>
        <button
          className="btn"
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(exportProgress()).then(() => setCopied(true));
          }}
        >
          {copied ? S.progress.copied : S.progress.export}
        </button>
        <button className="btn danger" type="button" onClick={() => setConfirm(true)}>
          {S.progress.reset}
        </button>
      </div>
      <AnimatePresence>{confirm && <Confirm onClose={() => setConfirm(false)} />}</AnimatePresence>
    </div>
  );
}

function Confirm({ onClose }: { onClose: () => void }): ReactElement {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <motion.div
      className="dialog"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reset-h"
        initial={{ scale: 0.96, y: 8 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.98 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="reset-h">{S.progress.resetTitle}</h2>
        <p className="dim">{S.progress.resetBody}</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button ref={cancelRef} className="btn" type="button" onClick={onClose}>
            {S.progress.cancel}
          </button>
          <button
            className="btn danger"
            type="button"
            onClick={() => {
              resetProgress();
              onClose();
            }}
          >
            {S.progress.confirm}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
