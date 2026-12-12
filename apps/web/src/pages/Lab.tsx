import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
} from "react";
import { conceptNumber, type Concept, type LabSpec, type Target } from "../content.ts";
import { ms, num, pct, t } from "../i18n.ts";
import { Chart } from "../lab/Chart.tsx";
import { labPassed, rulesPass } from "../lab/grade.ts";
import { LabRunner } from "../lab/runner.ts";
import { Scene } from "../lab/Scene.tsx";
import { BIN_S, type RunResult } from "../lab/types.ts";
import { recent } from "../lab/view.ts";
import { updateConcept, type Progress } from "../store.ts";
import { S } from "../strings.ts";
import { ConceptHead } from "../ui/ConceptHead.tsx";
import { IBulb, ICheck, ICross, ILock, IPause, IPlay, IRestart } from "../ui/icons.tsx";
import { useReducedMotion } from "../ui/useMedia.ts";

const SEEDS = [1, 2, 3, 4, 5];
const SPEEDS = [1, 10, 60];
const DEFAULT_SPEED = 60;
const ease = [0.2, 0.7, 0.2, 1] as const;

/** Runs survive leaving the page, so coming back to a size already checked is instant. */
const cache = new Map<string, RunResult>();
let sharedRunner: LabRunner | null = null;
const runner = (): LabRunner => (sharedRunner ??= new LabRunner());

type Metric = "util" | "p99" | "error";

/** The worst value of a target over the graded seeds, in the direction that fails it. */
function worst(result: RunResult, target: Target): number {
  const vals = result.seeds.map(
    (s) => s.targets.find((x) => x.id === target.id)?.value ?? Number.NaN,
  );
  return target.op === "<" || target.op === "<=" ? Math.max(...vals) : Math.min(...vals);
}

function targetLabel(target: Target): string {
  if (target.metric === "utilization") return S.lab.targetUtil;
  if (target.metric === "latency_ms")
    return t(target.aggregate === "p99" ? "metric.latency-p99" : "metric.latency-ms");
  if (target.metric === "error_rate") return S.lab.targetErr;
  return target.metric;
}

function fmtTarget(target: Target, v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (target.metric === "utilization") return pct(v);
  if (target.metric === "error_rate") return pct(v, v > 0 && v < 0.1 ? 1 : 0);
  if (target.metric === "latency_ms") return ms(v);
  return num(v);
}

const goal = (target: Target): string => {
  const v = fmtTarget(target, target.value);
  return target.op === "<" ? S.lab.below(v) : S.lab.atMost(v);
};

export function Lab({
  concept,
  lab,
  progress,
}: {
  concept: Concept;
  lab: LabSpec;
  progress: Progress;
}): ReactElement {
  const p = progress.concepts[concept.id];
  const edit = lab.allowed_edits[0];
  const editKey = edit === undefined ? "" : `${edit.node}.${edit.param}`;
  const node = lab.topology.nodes.find((n) => n.id === edit?.node);
  const base = Number(node?.params[edit?.param ?? ""] ?? 1);
  const rule = lab.structural_rules.find(
    (r) => r.args.node === edit?.node && r.args.param === edit?.param,
  );
  const budget = rule?.args.max;
  const appNode = lab.topology.nodes.find((n) => n.type === "api-server");
  const dbNode = lab.topology.nodes.find((n) => n.type === "db");
  const usersNode = lab.topology.nodes.find((n) => n.type === "client");
  const instances = Number(appNode?.params["instances"] ?? 1);
  const end = Math.max(...lab.targets.map((x) => x.window.to_s));
  const win = lab.targets[0]?.window ?? { from_s: 0, to_s: end };
  // The step where the rate first rises is the promo.
  const promoAt = lab.traffic.schedule.find(
    (x, i, all) => i > 0 && x.rate > (all[i - 1]?.rate ?? Infinity),
  )?.at_s;
  const readShare = lab.traffic.read_share ?? 1;
  const reduced = useReducedMotion();

  const [value, setValue] = useState<number>(p?.lab?.value?.[editKey] ?? base);
  const key = (v: number, seeds: number[]): string => `${lab.id}:${v}:${seeds.join(",")}`;
  const [baseline, setBaseline] = useState<RunResult | null>(
    () => cache.get(key(base, [1])) ?? null,
  );
  const [checked, setChecked] = useState<RunResult | null>(
    () => cache.get(key(p?.lab?.value?.[editKey] ?? base, SEEDS)) ?? null,
  );
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState<"baseline" | "design">(checked !== null ? "design" : "baseline");
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [metric, setMetric] = useState<Metric>("util");
  const [showDebrief, setShowDebrief] = useState(false);
  const timeRef = useRef(0);
  timeRef.current = time;

  // Seed 1 of the starting design, for the first play and as the line to compare against.
  useEffect(() => {
    if (baseline !== null) return;
    let gone = false;
    runner()
      .run(lab, {}, [1])
      .then((r) => {
        cache.set(key(base, [1]), r);
        if (gone) return;
        setBaseline(r);
        if (!reduced) setPlaying(true);
      })
      .catch(() => !gone && setError(true));
    return () => {
      gone = true;
    };
  }, [lab.id]);

  // The replay clock: simulated seconds advance at `speed` per real second.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const next = timeRef.current + dt * speed;
      if (next >= end) {
        setTime(end);
        setPlaying(false);
        return;
      }
      setTime(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, end]);

  const shown = view === "design" && checked !== null ? checked : baseline;
  const checkedValue = checked?.edits[editKey] ?? (checked !== null ? base : null);
  const dirty = checkedValue !== value;
  const ruleOk = rulesPass(lab, { [editKey]: value });
  const checkedRuleOk = checked === null || rulesPass(lab, checked.edits);
  const pass = checked !== null && labPassed(lab, checked, SEEDS.length);
  const hintsUsed = p?.lab?.hints ?? 0;
  const attempts = p?.lab?.attempts ?? 0;
  const debriefOpen = p?.lab?.passed === true || hintsUsed >= lab.hints.length;

  const check = useCallback((): void => {
    if (running !== null) return;
    const edits = { [editKey]: value };
    const done = (r: RunResult): void => {
      cache.set(key(value, SEEDS), r);
      setChecked(r);
      setView("design");
      setTime(0);
      setPlaying(!reduced);
      const ok = labPassed(lab, r, SEEDS.length);
      updateConcept(concept.id, (q) => ({
        ...q,
        lab: {
          // Checking the size already on record again is not a new attempt.
          attempts: (q.lab?.attempts ?? 0) + (q.lab?.value?.[editKey] === value ? 0 : 1),
          passed: q.lab?.passed === true || ok,
          hints: q.lab?.hints ?? 0,
          value: { [editKey]: value },
        },
      }));
    };
    const hit = cache.get(key(value, SEEDS));
    if (hit !== undefined) {
      done(hit);
      return;
    }
    setError(false);
    setRunning({ done: 0, total: SEEDS.length });
    runner()
      .run(lab, edits, SEEDS, (n) => setRunning({ done: n, total: SEEDS.length }))
      .then((r) => {
        setRunning(null);
        done(r);
      })
      .catch(() => {
        setRunning(null);
        setError(true);
      });
  }, [running, editKey, value, lab, concept.id, reduced]);

  const setV = (v: number): void => {
    if (edit === undefined) return;
    setValue(Math.min(edit.max, Math.max(edit.min, v)));
  };

  const series = shown?.play;
  const bins = (r: RunResult | null, m: Metric): number[] => (r === null ? [] : r.play.bins[m]);
  const chartSeries = [
    ...(baseline !== null
      ? [{ label: S.lab.baseline(base), values: bins(baseline, metric), color: "var(--faint)" }]
      : []),
    ...(checked !== null && checkedValue !== null
      ? [
          {
            label: S.lab.design(checkedValue),
            values: bins(checked, metric),
            color: "var(--acc)",
            width: 2.5,
          },
        ]
      : []),
  ];
  const metricTarget = lab.targets.find((x) =>
    metric === "util"
      ? x.metric === "utilization"
      : metric === "p99"
        ? x.metric === "latency_ms"
        : x.metric === "error_rate",
  );
  const yMax =
    metric === "util"
      ? 1
      : metric === "error"
        ? 1
        : Math.max(500, ...chartSeries.flatMap((s) => s.values)) * 1.08;
  const ticks = metric === "p99" ? niceTicks(yMax) : [0, 0.5, 1];
  const fmtY = (v: number): string => (metric === "p99" ? ms(v) : pct(v));
  const chartName =
    metric === "util" ? S.lab.chart.util : metric === "p99" ? S.lab.chart.p99 : S.lab.chart.error;
  // The same 3-second average the users node shows, so the two numbers agree; the last second is the end of the run.
  const rateNow =
    series === undefined
      ? 0
      : Math.round(
          recent(
            series.edges[`${usersNode?.id}->${appNode?.id}`],
            Math.min(time, series.seconds - 1),
            3,
          ),
        );
  const promo = promoAt !== undefined && time >= promoAt;
  const sceneValue = view === "design" && checkedValue !== null ? checkedValue : base;
  const num2 = conceptNumber(concept.id);

  return (
    <div>
      <ConceptHead
        concept={concept}
        p={p}
        here="lab"
        title={lab.title}
        kicker={
          <>
            <span className="k">{S.lab.kicker(num2)}</span>
            {lab.illustrative && (
              <span className="tag warn" title={t("honesty.illustrative.explain")}>
                {S.lab.illustrative}
              </span>
            )}
          </>
        }
      >
        <p className="dim">{lab.goal.trim()}</p>
      </ConceptHead>

      <div className="lab-grid">
        <div className="lab-col">
          <section className="panel clock" aria-label={S.lab.clock}>
            <div>
              <div className="t" aria-live="off">
                {S.lab.second(Math.floor(time))} <small>{S.lab.of(end)}</small>
              </div>
              <div className="dim" style={{ fontSize: 13, marginTop: 4 }}>
                {S.lab.perSecond(speed)}
              </div>
            </div>
            <div />
            <div className="ctrl">
              <button
                className="btn sm pri"
                type="button"
                disabled={shown === null}
                onClick={() => {
                  if (time >= end) setTime(0);
                  setPlaying(!playing);
                }}
                style={{ minWidth: 96 }}
              >
                {playing ? <IPause /> : time >= end ? <IRestart /> : <IPlay />}
                {playing
                  ? t("ui.play.pause")
                  : time >= end
                    ? t("ui.play.run-again")
                    : t("ui.play.play")}
              </button>
              <div className="seg" role="group" aria-label={t("ui.play.speed")}>
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={speed === s}
                    onClick={() => setSpeed(s)}
                  >
                    {t("ui.play.speed-value", { speed: s })}
                  </button>
                ))}
              </div>
            </div>
            <Scrubber
              time={time}
              end={end}
              win={{ from: win.from_s, to: win.to_s }}
              marks={promoAt !== undefined ? [promoAt] : []}
              onSeek={(s) => setTime(s)}
              disabled={shown === null}
            />
            <div className="caption">
              {checked !== null ? (
                <div className="seg" role="group" aria-label={t("ui.play.time")}>
                  <button
                    type="button"
                    aria-pressed={view === "baseline"}
                    onClick={() => setView("baseline")}
                  >
                    {S.lab.baseline(base)}
                  </button>
                  <button
                    type="button"
                    aria-pressed={view === "design"}
                    onClick={() => setView("design")}
                  >
                    {S.lab.design(checkedValue ?? base)}
                  </button>
                </div>
              ) : value !== base ? (
                <span>{S.lab.notRunYet(base, value)}</span>
              ) : (
                <span>{t("ui.play.seed", { seed: 1, total: SEEDS.length })}</span>
              )}
            </div>
          </section>

          <section className="panel scene-panel" aria-labelledby="scene-h">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 14,
              }}
            >
              <h2 id="scene-h" style={{ fontSize: 16 }}>
                {S.lab.scene}
              </h2>
              <span className="mono dim" style={{ fontSize: 12 }}>
                {promo ? S.lab.phasePromo(rateNow) : S.lab.phaseCalm(rateNow)}
              </span>
            </div>
            {series !== undefined && shown !== null ? (
              <Scene
                series={series}
                t={time}
                playing={playing}
                users={usersNode?.id ?? "users"}
                app={appNode?.id ?? "app"}
                db={dbNode?.id ?? "db"}
                instances={instances}
                writeShare={1 - readShare}
                cores={sceneValue}
              />
            ) : (
              <Loading error={error} done={running?.done ?? 0} total={1} />
            )}
            <div className="scene-key">
              <span>
                <span className="dot" />
                <span className="dot w" />
                {S.lab.keyDots(Math.round(readShare * 100), Math.round((1 - readShare) * 100))}
              </span>
              <span>{S.lab.keySplit(instances)}</span>
            </div>
          </section>

          <section className="panel chart-panel" aria-labelledby="chart-h">
            <div className="chart-head">
              <h2 id="chart-h" style={{ fontSize: 16 }}>
                {S.lab.chartTitle(chartName)}
              </h2>
              <div className="seg" role="group" aria-label={t("metric.node-status")}>
                {(["util", "p99", "error"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={metric === m}
                    onClick={() => setMetric(m)}
                  >
                    {m === "util"
                      ? t("metric.utilization")
                      : m === "p99"
                        ? "p99"
                        : S.lab.errorShort}
                  </button>
                ))}
              </div>
            </div>
            <div className="chart-legend">
              {chartSeries.map((s) => (
                <span key={s.label}>
                  <i style={{ background: s.color, height: s.width ?? 2 }} />
                  {s.label}
                </span>
              ))}
              {metricTarget !== undefined && (
                <span>
                  <i style={{ borderTop: "2px dashed var(--warn)", height: 0 }} />
                  {S.lab.limit(fmtTarget(metricTarget, metricTarget.value))}
                </span>
              )}
            </div>
            <Chart
              series={chartSeries}
              binS={BIN_S}
              end={end}
              yMax={yMax}
              ticks={ticks}
              format={fmtY}
              limit={
                metricTarget !== undefined ? { value: metricTarget.value, label: "" } : undefined
              }
              window={{ from: win.from_s, to: win.to_s, label: S.lab.graded(win.from_s, win.to_s) }}
              marks={promoAt !== undefined ? [{ at: promoAt, label: S.lab.promo }] : []}
              t={time}
              aria={S.lab.chartAria(chartName)}
              onSeek={(s) => setTime(s)}
            />
          </section>

          <details className="panel lab-notes" style={{ padding: "14px 20px" }}>
            <summary
              className="k"
              style={{ cursor: "pointer", minHeight: 32, display: "flex", alignItems: "center" }}
            >
              {t("honesty.note")}
            </summary>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                marginTop: 8,
                fontSize: 14,
              }}
              className="dim"
            >
              {lab.illustrative && (
                <p>
                  <b style={{ color: "var(--warn)" }}>{t("honesty.illustrative")}.</b>{" "}
                  {t("honesty.illustrative.explain")}
                </p>
              )}
              {lab.illustrative_note !== undefined && <p>{lab.illustrative_note}</p>}
              <p>{S.lab.keyMapping}</p>
              <p>{t("ui.check.seeds.explain")}</p>
            </div>
          </details>
        </div>

        <aside className="panel tune" aria-labelledby="tune-h">
          <h2 id="tune-h" style={{ fontSize: 18 }}>
            {S.lab.tuneTitle}
          </h2>
          {edit !== undefined && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="k" htmlFor="edit-v">
                {t(`param.${edit.param.replace(/_/g, "-")}`)}
              </label>
              <div className="stepper">
                <button
                  type="button"
                  aria-label={S.lab.dec}
                  onClick={() => setV(value - 1)}
                  disabled={value <= edit.min}
                >
                  −
                </button>
                <output id="edit-v" aria-live="polite">
                  {value}
                </output>
                <button
                  type="button"
                  aria-label={S.lab.inc}
                  onClick={() => setV(value + 1)}
                  disabled={value >= edit.max}
                >
                  +
                </button>
              </div>
              <input
                className="range"
                type="range"
                min={edit.min}
                max={edit.max}
                value={value}
                onChange={(e) => setV(Number(e.target.value))}
                aria-label={t(`param.${edit.param.replace(/_/g, "-")}`)}
              />
              <span className="dim" style={{ fontSize: 13 }}>
                {budget !== undefined
                  ? S.lab.budget(budget)
                  : t("ui.tune.range", { min: edit.min, max: edit.max })}{" "}
                · {t("ui.tune.original", { original: base })}
              </span>
            </div>
          )}

          <div>
            <div className="k" style={{ marginBottom: 4 }}>
              {S.lab.targetsTitle}
            </div>
            {lab.targets.map((target) => {
              const graded = checked !== null && !dirty;
              // Before a check, the row shows where the starting design stands (seed 1), so the goal reads against a number.
              const start =
                baseline?.seeds[0]?.targets.find((x) => x.id === target.id)?.value ?? Number.NaN;
              const v = graded ? worst(checked, target) : start;
              const ok =
                graded &&
                checked.seeds.every(
                  (s) => s.targets.find((x) => x.id === target.id)?.pass === true,
                );
              return (
                <div className="target" key={target.id}>
                  <span style={{ fontSize: 14 }}>{targetLabel(target)}</span>
                  <span className={!graded ? "tag" : ok ? "tag ok" : "tag bad"}>
                    {!graded ? S.lab.notChecked : ok ? S.lab.met : S.lab.notMet}
                  </span>
                  <span className="v">
                    {graded
                      ? fmtTarget(target, v)
                      : Number.isFinite(v)
                        ? S.lab.atStart(fmtTarget(target, v))
                        : "—"}
                  </span>
                  <span className="v" style={{ textAlign: "right" }}>
                    {goal(target)}
                  </span>
                </div>
              );
            })}
            {rule !== undefined && (
              <div className="target">
                <span style={{ fontSize: 14 }}>{S.lab.budgetRule}</span>
                <span className={ruleOk ? "tag ok" : "tag bad"}>
                  {ruleOk ? S.lab.safe : S.lab.over}
                </span>
                <span className="v">{S.lab.dbCores(value)}</span>
                <span className="v" style={{ textAlign: "right" }}>
                  {S.lab.atMost(String(rule.args.max ?? ""))}
                </span>
              </div>
            )}
          </div>

          {running !== null ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }} role="status">
              <button className="btn pri wide" type="button" disabled>
                {S.lab.checking(Math.min(running.done + 1, running.total), running.total)}
              </button>
              <div className="progress">
                <b style={{ width: `${(running.done / running.total) * 100}%` }} />
              </div>
            </div>
          ) : (
            <button
              className="btn pri wide"
              type="button"
              onClick={check}
              disabled={baseline === null && !error}
            >
              {S.lab.check(SEEDS.length)}
            </button>
          )}
          {error && (
            <p className="note" role="alert">
              {t("ui.error.run-failed")}
            </p>
          )}
          {dirty && checked !== null && running === null && <p className="note">{S.lab.dirty}</p>}

          <AnimatePresence initial={false}>
            {checked !== null && !dirty && (
              <motion.div
                key={`${checkedValue}`}
                className={pass ? "verdict ok" : "verdict no"}
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.35, ease } }}
                exit={{ opacity: 0 }}
                role="status"
              >
                <h3>
                  <span
                    style={{ color: pass ? "var(--ok)" : "var(--bad)", display: "inline-flex" }}
                  >
                    {pass ? <ICheck /> : <ICross />}
                  </span>
                  {pass ? S.lab.passTitle : S.lab.failTitle}
                </h3>
                <span className="mono" style={{ fontSize: 13 }}>
                  {t("ui.check.seeds", { passed: checked.passed, total: SEEDS.length })}
                </span>
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {checked.seeds.map((s, k) => (
                    <motion.span
                      key={s.seed}
                      className={s.pass ? "tag ok" : "tag bad"}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1, transition: { delay: 0.08 * k } }}
                    >
                      {S.lab.seed(s.seed)} {s.pass ? "✓" : "✗"}
                    </motion.span>
                  ))}
                </div>
                <ul className="vlist">
                  {[
                    ...lab.targets.map((target) => {
                      const ok = checked.seeds.every(
                        (s) => s.targets.find((x) => x.id === target.id)?.pass === true,
                      );
                      return {
                        id: target.id,
                        ok,
                        text: ok ? target.feedback_pass : target.feedback_fail,
                      };
                    }),
                    ...(rule !== undefined
                      ? [
                          {
                            id: "rule",
                            ok: checkedRuleOk,
                            text: checkedRuleOk ? rule.feedback_pass : rule.feedback_fail,
                          },
                        ]
                      : []),
                  ]
                    // What still fails comes first, so the next step is the first line.
                    .sort((a, b) => Number(a.ok) - Number(b.ok))
                    .map((line) => (
                      <li key={line.id} className={line.ok ? "ok" : "no"}>
                        <span aria-hidden="true">{line.ok ? <ICheck /> : <ICross />}</span>
                        <span>{line.text}</span>
                      </li>
                    ))}
                </ul>
                <span className="faint" style={{ fontSize: 12 }}>
                  {S.lab.attempts(attempts)}
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <AnimatePresence initial={false}>
              {lab.hints.slice(0, hintsUsed).map((h) => (
                <motion.div
                  key={h.tier}
                  className="hint"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto", transition: { duration: 0.3, ease } }}
                  style={{ overflow: "hidden" }}
                >
                  <div className="k" style={{ marginBottom: 4 }}>
                    {t("ui.hint.title", { tier: h.tier })}
                  </div>
                  {h.text}
                </motion.div>
              ))}
            </AnimatePresence>
            <button
              className="btn wide"
              type="button"
              disabled={hintsUsed >= lab.hints.length}
              onClick={() =>
                updateConcept(concept.id, (q) => ({
                  ...q,
                  lab: {
                    attempts: q.lab?.attempts ?? 0,
                    passed: q.lab?.passed === true,
                    hints: Math.min(lab.hints.length, (q.lab?.hints ?? 0) + 1),
                    value: q.lab?.value,
                  },
                }))
              }
            >
              <IBulb />
              {hintsUsed >= lab.hints.length
                ? S.lab.hintsDone
                : S.lab.hint(hintsUsed, lab.hints.length)}
            </button>
          </div>

          <div
            style={{
              borderTop: "1px solid var(--line)",
              paddingTop: 14,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div className="k">{t("ui.debrief.title")}</div>
            {debriefOpen ? (
              showDebrief ? (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  style={{ fontSize: 14 }}
                >
                  {lab.debrief.trim()}
                </motion.p>
              ) : (
                <button className="btn wide" type="button" onClick={() => setShowDebrief(true)}>
                  {S.lab.debriefOpen}
                </button>
              )
            ) : (
              <p className="dim" style={{ fontSize: 13, display: "flex", gap: 8 }}>
                <ILock />
                {S.lab.debriefLocked}
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function niceTicks(max: number): number[] {
  const step = max > 1500 ? 1000 : max > 600 ? 250 : 100;
  const out: number[] = [];
  for (let v = 0; v <= max; v += step) out.push(v);
  return out;
}

function Loading({
  error,
  done,
  total,
}: {
  error: boolean;
  done: number;
  total: number;
}): ReactElement {
  return (
    <div
      style={{ height: 240, display: "grid", placeItems: "center", textAlign: "center" }}
      role="status"
    >
      {error ? (
        <p className="dim">{t("ui.error.run-failed")}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
          <motion.div
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              border: "3px solid var(--line2)",
              borderTopColor: "var(--acc)",
            }}
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 0.9, ease: "linear" }}
          />
          <span className="dim" style={{ fontSize: 14 }}>
            {S.lab.running}
          </span>
          <span className="faint" style={{ fontSize: 12 }}>
            {S.lab.runningBody(Math.min(done + 1, total), total)}
          </span>
        </div>
      )}
    </div>
  );
}

function Scrubber(props: {
  time: number;
  end: number;
  win: { from: number; to: number };
  marks: number[];
  onSeek: (s: number) => void;
  disabled: boolean;
}): ReactElement {
  const { time, end } = props;
  const ref = useRef<HTMLDivElement>(null);
  const seekAt = (e: PointerEvent<HTMLDivElement>): void => {
    const r = ref.current?.getBoundingClientRect();
    if (r === undefined) return;
    props.onSeek(Math.max(0, Math.min(end, ((e.clientX - r.left) / r.width) * end)));
  };
  const f = (s: number): string => `${(s / end) * 100}%`;
  return (
    <div
      ref={ref}
      className="scrub"
      role="slider"
      tabIndex={props.disabled ? -1 : 0}
      aria-disabled={props.disabled ? true : undefined}
      aria-label={t("ui.play.position")}
      aria-valuemin={0}
      aria-valuemax={end}
      aria-valuenow={Math.floor(time)}
      aria-valuetext={S.lab.second(Math.floor(time))}
      onPointerDown={(e) => {
        if (props.disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        seekAt(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) seekAt(e);
      }}
      onKeyDown={(e) => {
        if (props.disabled) return;
        const step = e.shiftKey ? 60 : 10;
        if (e.key === "ArrowRight") props.onSeek(Math.min(end, time + step));
        else if (e.key === "ArrowLeft") props.onSeek(Math.max(0, time - step));
        else if (e.key === "Home") props.onSeek(0);
        else if (e.key === "End") props.onSeek(end);
        else return;
        e.preventDefault();
      }}
    >
      <div className="track" />
      <div
        className="win"
        style={{
          left: f(props.win.from),
          width: `${((props.win.to - props.win.from) / end) * 100}%`,
        }}
      />
      <div className="fill" style={{ width: f(time) }} />
      {props.marks.map((m) => (
        <div key={m} className="mark" style={{ left: f(m) }} />
      ))}
      <div className="head" style={{ left: f(time) }} />
    </div>
  );
}
