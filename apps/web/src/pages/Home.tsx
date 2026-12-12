import { motion } from "motion/react";
import type { CSSProperties, ReactElement } from "react";
import { conceptById, conceptNumber, concepts, type Concept } from "../content.ts";
import {
  answered,
  isDone,
  nextStepOf,
  stepHref,
  unitCounts,
  unitNext,
  type Step,
} from "../progress.ts";
import { href } from "../router.ts";
import type { Progress } from "../store.ts";
import { S } from "../strings.ts";
import { Pips } from "../ui/Pips.tsx";
import { useMedia } from "../ui/useMedia.ts";

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05 } },
};
const rise = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.7, 0.2, 1] as const } },
};

export function Home({ progress }: { progress: Progress }): ReactElement {
  const counts = unitCounts(progress);
  const labs = concepts.filter((c) => c.lab !== null).length;
  const next = unitNext(progress);
  const wide = useMedia("(min-width: 961px)");
  return (
    <motion.div variants={stagger} initial="hidden" animate="show">
      <motion.div className="hero" variants={rise}>
        <div className="hero-text">
          <div className="k">{S.unit}</div>
          <h1>{S.unitTitle}</h1>
          <p className="dim">
            {S.unitLead}
            {labs > 0 && S.unitLeadLab(labs)}
          </p>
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
      </motion.div>

      <div className="home-grid">
        <motion.section className="panel map" variants={rise} aria-labelledby="peta">
          <div className="map-head">
            <h2 id="peta" style={{ fontSize: 16 }}>
              {S.map.title}
            </h2>
          </div>
          {wide ? <MapWide progress={progress} /> : <MapNarrow progress={progress} />}
          <div className="legend">
            <span>
              <span className="pin d" aria-hidden="true" />
              {S.map.done}
            </span>
            <span>
              <span className="pin nx" aria-hidden="true" />
              {S.map.next}
            </span>
            <span>
              <span className="pin" aria-hidden="true" />
              {S.map.todo}
            </span>
          </div>
        </motion.section>
        <motion.div variants={rise} style={{ display: "flex" }}>
          <NextCard progress={progress} next={next} />
        </motion.div>
      </div>

      <motion.section variants={rise} style={{ marginTop: 32 }} aria-labelledby="daftar">
        <h2 id="daftar" style={{ fontSize: 16, marginBottom: 12 }}>
          {S.list.title}
        </h2>
        {wide ? (
          <ListWide progress={progress} next={next} />
        ) : (
          <ListNarrow progress={progress} next={next} />
        )}
      </motion.section>
    </motion.div>
  );
}

/** A pin for one concept on the unit map, linking to where that concept continues. */
function Pin({
  id,
  progress,
  hidden,
}: {
  id: string;
  progress: Progress;
  hidden?: boolean;
}): ReactElement {
  const c = conceptById(id) as Concept;
  const p = progress.concepts[id];
  const step = nextStepOf(c, p);
  const next = unitNext(progress);
  const state = step === null ? "d" : next?.concept.id === id ? "nx" : "";
  const word = state === "d" ? S.map.done : state === "nx" ? S.map.next : S.map.todo;
  return (
    <a
      className={`pin ${state}`}
      href={step === null ? href({ name: "read", id }) : stepHref(c, step, p)}
      aria-label={S.map.pin(conceptNumber(id), c.title, word)}
      title={c.title}
      style={hidden ? { visibility: "hidden" } : undefined}
    >
      {conceptNumber(id)}
    </a>
  );
}

const Flow = ({ style }: { style?: CSSProperties }): ReactElement => (
  <div className="flow" style={style} aria-hidden="true">
    <i />
    <i />
    <i />
  </div>
);
const VFlow = ({ h }: { h: number }): ReactElement => (
  <div className="vflow" style={{ height: h }} aria-hidden="true">
    <i />
    <i />
  </div>
);

function Node({ name, sub }: { name: string; sub: string }): ReactElement {
  return (
    <div className="node">
      <b>{name}</b>
      <span>{sub}</span>
    </div>
  );
}

function MapWide({ progress }: { progress: Progress }): ReactElement {
  return (
    <div className="mapd">
      <div className="mcol">
        <Pin id="request-lifecycle" progress={progress} />
        <Node name={S.map.browser} sub={S.map.browserSub} />
      </div>
      <Flow style={{ width: 48, flex: "none", marginTop: 32 }} />
      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <div className="mbox">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <span className="k" style={{ flex: 1 }}>
              {S.map.machine}
            </span>
            <Pin id="basic-monitoring" progress={progress} />
            <Pin id="single-machine-limits" progress={progress} />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <div className="mcol">
              <span className="pin" style={{ visibility: "hidden" }} aria-hidden="true" />
              <Node name={S.map.proxy} sub={S.map.proxySub} />
            </div>
            <Flow style={{ flex: 1, minWidth: 16, marginBottom: 26 }} />
            <div className="mcol">
              <div style={{ display: "flex", gap: 4 }}>
                <Pin id="app-plus-database" progress={progress} />
                <Pin id="simple-deploys" progress={progress} />
              </div>
              <Node name={S.map.app} sub={S.map.appSub} />
            </div>
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 6,
                marginBottom: 14,
              }}
            >
              <Pin id="connection-pooling" progress={progress} />
              <Flow style={{ width: "100%" }} />
            </div>
            <div className="mcol">
              <Pin id="indexes-query-basics" progress={progress} />
              <Node name={S.map.db} sub={S.map.dbSub} />
            </div>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", paddingRight: 40 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div className="dash-v" style={{ height: 28 }} />
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Pin id="backup-recovery" progress={progress} />
              <div className="node" style={{ padding: "6px 10px" }}>
                <b style={{ fontSize: 13 }}>{S.map.backup}</b>
                <span>{S.map.backupSub}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RowNode({
  name,
  sub,
  children,
}: {
  name: string;
  sub: string;
  children: ReactElement;
}): ReactElement {
  return (
    <div
      className="node"
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
    >
      <div>
        <b>{name}</b>
        <span>{sub}</span>
      </div>
      {children}
    </div>
  );
}

function MapNarrow({ progress }: { progress: Progress }): ReactElement {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
      <RowNode name={S.map.browser} sub={S.map.browserSub}>
        <Pin id="request-lifecycle" progress={progress} />
      </RowNode>
      <VFlow h={24} />
      <div className="mbox" style={{ padding: 12, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
          <span className="k" style={{ flex: 1 }}>
            {S.map.machine}
          </span>
          <Pin id="basic-monitoring" progress={progress} />
          <Pin id="single-machine-limits" progress={progress} />
        </div>
        <Node name={S.map.proxy} sub={S.map.proxySub} />
        <VFlow h={20} />
        <RowNode name={S.map.app} sub={S.map.appSub}>
          <div style={{ display: "flex", gap: 4 }}>
            <Pin id="app-plus-database" progress={progress} />
            <Pin id="simple-deploys" progress={progress} />
          </div>
        </RowNode>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            height: 40,
          }}
        >
          <div className="vflow" style={{ height: 40, margin: 0 }} aria-hidden="true">
            <i />
            <i />
          </div>
          <Pin id="connection-pooling" progress={progress} />
        </div>
        <RowNode name={S.map.db} sub={S.map.dbSub}>
          <Pin id="indexes-query-basics" progress={progress} />
        </RowNode>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", paddingRight: 24 }}>
        <div className="dash-v" style={{ height: 20 }} />
      </div>
      <RowNode name={S.map.backup} sub={S.map.backupSub}>
        <Pin id="backup-recovery" progress={progress} />
      </RowNode>
    </div>
  );
}

function NextCard({
  progress,
  next,
}: {
  progress: Progress;
  next: { concept: Concept; step: Step } | null;
}): ReactElement {
  if (next === null) {
    return (
      <section className="panel next" style={{ flex: 1 }} aria-labelledby="next">
        <div className="k" id="next">
          {S.next.label}
        </div>
        <h2>{S.next.allDone}</h2>
        <p className="dim" style={{ fontSize: 14 }}>
          {S.next.allDoneBody}
        </p>
        <div className="actions">
          <a className="btn pri wide" href="#/progres">
            {S.next.progress}
          </a>
        </div>
      </section>
    );
  }
  const { concept: c, step } = next;
  const p = progress.concepts[c.id];
  const sec = p?.sec ?? 0;
  const done = answered(c, p);
  const body =
    step === "read"
      ? sec > 0
        ? S.next.bodyResume(sec + 1, c.sections.length)
        : S.next.bodyRead(c.sections.length)
      : step === "quiz"
        ? S.next.bodyQuiz(done, c.questions.length)
        : S.next.bodyLab;
  const cta =
    step === "read"
      ? sec > 0
        ? S.next.readResume
        : S.next.readStart
      : step === "quiz"
        ? done > 0
          ? S.next.quizResume
          : S.next.quiz
        : S.next.lab;
  return (
    <section className="panel next" style={{ flex: 1 }} aria-labelledby="next">
      <div className="k" id="next">
        {S.next.label}
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "baseline" }}>
        <span className="mono dim" style={{ fontSize: 20 }}>
          {conceptNumber(c.id)}
        </span>
        <h2>{c.title}</h2>
      </div>
      <p className="dim" style={{ fontSize: 14 }}>
        {body}
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <span className={isDone(c, p, "read") ? "tag ok" : step === "read" ? "tag acc" : "tag"}>
          {S.steps.read}{" "}
          {isDone(c, p, "read")
            ? S.list.done
            : `${Math.min(sec + 1, c.sections.length)}/${c.sections.length}`}
        </span>
        <span className={isDone(c, p, "quiz") ? "tag ok" : step === "quiz" ? "tag acc" : "tag"}>
          {S.steps.quiz} {done}/{c.questions.length}
        </span>
        {c.lab !== null && (
          <span className={isDone(c, p, "lab") ? "tag ok" : step === "lab" ? "tag acc" : "tag"}>
            {S.steps.lab}
          </span>
        )}
      </div>
      <div className="actions">
        <a className="btn pri wide" href={stepHref(c, step, p)}>
          {cta}
        </a>
        {step !== "read" && (
          <a className="btn wide" href={href({ name: "read", id: c.id })}>
            {S.next.reread}
          </a>
        )}
      </div>
    </section>
  );
}

function stepCell(
  c: Concept,
  progress: Progress,
  next: { concept: Concept; step: Step } | null,
  step: Step,
): ReactElement {
  if (step === "lab" && c.lab === null) return <span className="st na">{S.list.none}</span>;
  const p = progress.concepts[c.id];
  if (isDone(c, p, step)) return <span className="st d">{S.list.done}</span>;
  if (next?.concept.id === c.id && next.step === step)
    return <span className="st nx">{S.list.next}</span>;
  if (step === "quiz" && answered(c, p) > 0)
    return (
      <span className="st">
        {answered(c, p)}/{c.questions.length}
      </span>
    );
  return <span className="st">{S.list.todo}</span>;
}

function ListWide({
  progress,
  next,
}: {
  progress: Progress;
  next: { concept: Concept; step: Step } | null;
}): ReactElement {
  return (
    <div className="rows">
      <div className="row hd k" aria-hidden="true">
        <span>{S.list.no}</span>
        <span>{S.list.concept}</span>
        <span>{S.list.read}</span>
        <span>{S.list.quiz}</span>
        <span>{S.list.lab}</span>
        <span />
      </div>
      {concepts.map((c) => {
        const p = progress.concepts[c.id];
        const step = nextStepOf(c, p);
        const cur = next?.concept.id === c.id;
        const started = p !== undefined && (p.sec !== undefined || (p.qa?.length ?? 0) > 0);
        return (
          <div key={c.id} className={cur ? "row cur" : "row"}>
            <span className="mono dim">{conceptNumber(c.id)}</span>
            <a
              href={href({ name: "read", id: c.id })}
              style={{ fontWeight: 500, textDecoration: "none" }}
            >
              {c.title}
            </a>
            {stepCell(c, progress, next, "read")}
            {stepCell(c, progress, next, "quiz")}
            {stepCell(c, progress, next, "lab")}
            <a
              className={cur ? "btn sm pri" : "btn sm"}
              href={step === null ? href({ name: "read", id: c.id }) : stepHref(c, step, p)}
              aria-label={`${step === null ? S.list.open : cur || started ? S.list.resume : S.list.start}: ${c.title}`}
            >
              {step === null ? S.list.open : cur || started ? S.list.resume : S.list.start}
            </a>
          </div>
        );
      })}
    </div>
  );
}

function ListNarrow({
  progress,
  next,
}: {
  progress: Progress;
  next: { concept: Concept; step: Step } | null;
}): ReactElement {
  return (
    <div className="mrows">
      {concepts.map((c) => {
        const p = progress.concepts[c.id];
        const step = nextStepOf(c, p);
        return (
          <a
            key={c.id}
            href={step === null ? href({ name: "read", id: c.id }) : stepHref(c, step, p)}
          >
            <span className="mono dim" style={{ fontSize: 13 }}>
              {conceptNumber(c.id)}
            </span>
            <span style={{ fontSize: 15, lineHeight: 1.35 }}>{c.title}</span>
            <Pips concept={c} p={p} next={next?.concept.id === c.id ? next.step : null} />
          </a>
        );
      })}
    </div>
  );
}
