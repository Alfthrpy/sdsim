// One tune lab, in the flow of docs/design/lab-flow.md: case, play the baseline, tune, play your design,
// check. Play is a replay of the recorded run (seed 1), so what the learner watches is a graded run.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatMetric,
  formatParam,
  metricLabel,
  componentLabel,
  opLabel,
  paramHelp,
  paramLabel,
  t,
} from "../i18n.ts";
import type { LabEntry } from "../labs.ts";
import { passes } from "../sim/passes.ts";
import { simulate, SimError, workersSupported } from "../sim/client.ts";
import type { Edit, LabSpec, Recording, StructuralRule } from "../sim/types.ts";
import { Chart } from "./Chart.tsx";
import { smooth } from "./state.ts";
import { Topology } from "./Topology.tsx";

const SEEDS = [1, 2, 3, 4, 5];
const SPEEDS = [10, 30, 60];
/** Failed checks after which the debrief opens without a pass (A4 rule). */
const DEBRIEF_AFTER = 3;

type Step = "case" | "play" | "tune" | "check";

interface CheckResult {
  recordings: Recording[];
  edits: Edit[];
}

const key = (node: string, param: string): string => `${node}.${param}`;

function originalValue(spec: LabSpec, node: string, param: string): number {
  const v = spec.topology.nodes.find((n) => n.id === node)?.params?.[param];
  return typeof v === "number" ? v : 0;
}

function editsOf(spec: LabSpec, values: Readonly<Record<string, number>>): Edit[] {
  return spec.allowed_edits
    .map((a) => ({
      node: a.node,
      param: a.param,
      value: values[key(a.node, a.param)] ?? originalValue(spec, a.node, a.param),
    }))
    .filter((e) => e.value !== originalValue(spec, e.node, e.param));
}

function ruleHolds(spec: LabSpec, rule: StructuralRule, edits: readonly Edit[]): boolean {
  const node = String(rule.args["node"]);
  const param = String(rule.args["param"]);
  const edited = edits.find((e) => e.node === node && e.param === param);
  const value = edited?.value ?? originalValue(spec, node, param);
  switch (rule.predicate) {
    case "param-unchanged":
      return edited === undefined;
    case "param-range": {
      const min = rule.args["min"];
      const max = rule.args["max"];
      return (typeof min !== "number" || value >= min) && (typeof max !== "number" || value <= max);
    }
    default:
      return true;
  }
}

function errorText(error: unknown): string {
  if (error instanceof SimError && error.kind === "budget") return t("ui.error.budget-exceeded");
  if (error instanceof SimError && error.kind === "failed") return t("ui.error.run-failed");
  return t("ui.error.generic");
}

function HonestyBadge({ label }: { label: string }) {
  return (
    <details className={`badge ${label}`}>
      <summary>{t(`honesty.${label}`)}</summary>
      <p>{t(`honesty.${label}.explain`)}</p>
    </details>
  );
}

export function LabPage({ lab }: { lab: LabEntry }) {
  const spec = lab.spec;
  const [step, setStep] = useState<Step>("case");
  const [baseline, setBaseline] = useState<Recording>();
  const [design, setDesign] = useState<Recording>();
  const [values, setValues] = useState<Record<string, number>>({});
  const [running, setRunning] = useState<string>();
  const [error, setError] = useState<string>();
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);
  const [sheet, setSheet] = useState(false);
  const [check, setCheck] = useState<CheckResult>();
  const [attempts, setAttempts] = useState(0);
  const [hints, setHints] = useState(0);
  const checkRef = useRef<HTMLElement>(null);

  const end = baseline?.endTime ?? 600;
  const edits = useMemo(() => editsOf(spec, values), [spec, values]);
  const editable = useMemo(() => new Set(spec.allowed_edits.map((a) => a.node)), [spec]);
  const shown = design ?? baseline;

  // Replay clock: `speed` simulated seconds per wall-clock second.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const dt = (now - last) / 1000;
      last = now;
      setTime((t0) => {
        const next = t0 + dt * speed;
        if (next >= end) {
          setPlaying(false);
          return end;
        }
        return next;
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, end]);

  const run = useCallback(
    async (withEdits: readonly Edit[], into: "baseline" | "design") => {
      setError(undefined);
      setRunning(t("ui.play.running"));
      try {
        const [rec] = await simulate(spec, withEdits, [1]);
        if (rec === undefined) return;
        if (into === "baseline") setBaseline(rec);
        else setDesign(rec);
        setTime(0);
        setPlaying(true);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setRunning(undefined);
      }
    },
    [spec],
  );

  const playBaseline = (): void => {
    setStep("play");
    void run([], "baseline");
  };

  const playDesign = (): void => {
    setSheet(false);
    setStep("play");
    setCheck(undefined);
    void run(edits, "design");
  };

  const runCheck = async (): Promise<void> => {
    setSheet(false);
    setStep("check");
    setError(undefined);
    setPlaying(false);
    setRunning(t("ui.check.running"));
    const snapshot = edits;
    try {
      const recordings = await simulate(spec, snapshot, SEEDS, (rec, i) => {
        if (i === 0) setDesign(rec);
      });
      setCheck({ recordings, edits: snapshot });
      setAttempts((a) => a + 1);
      requestAnimationFrame(() =>
        checkRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setRunning(undefined);
    }
  };

  const steps: Step[] = ["case", "play", "tune", "check"];
  const stepIndex = steps.indexOf(step);

  // Charts: each node target, the cache hit ratio, the clients' p95 latency. Memoised on the recordings, so
  // the replay clock moves only the cursor and never rebuilds a chart.
  const baselineLabel = t("ui.play.baseline");
  const designLabel = t("ui.play.your-design");
  const pct = useCallback((v: number) => formatMetric("utilization", v), []);
  const ms = useCallback((v: number) => formatMetric("latency_ms", v), []);
  const charts = useMemo(() => {
    const line = (
      rec: Recording | undefined,
      pick: (r: Recording) => readonly number[] | undefined,
    ) => {
      const v = rec && pick(rec);
      return v ? smooth(v.map((x) => x)) : undefined;
    };
    const zeroNaN = (v: readonly number[] | undefined) => v?.map((x) => (Number.isNaN(x) ? 0 : x));
    const typeOf = (id: string | undefined) =>
      spec.topology.nodes.find((n) => n.id === id)?.type ?? "";
    const out: Array<{
      key: string;
      title: string;
      baseline?: number[];
      design?: number[];
      target?: number;
      window?: { from: number; to: number };
      format: (v: number) => string;
      max?: number;
    }> = [];
    for (const tg of spec.targets) {
      if (tg.node === undefined || tg.metric !== "utilization") continue;
      const id = tg.node;
      out.push({
        key: tg.id,
        title: `${metricLabel(tg.metric)} ${componentLabel(typeOf(id))}`,
        baseline: line(baseline, (r) => r.nodes[id]?.utilization),
        design: line(design, (r) => r.nodes[id]?.utilization),
        target: tg.value,
        window: { from: tg.window.from_s, to: tg.window.to_s },
        format: pct,
        max: 1,
      });
    }
    for (const c of spec.topology.nodes.filter((n) => n.type === "cache")) {
      out.push({
        key: c.id,
        title: metricLabel("cache_hit_ratio"),
        baseline: line(baseline, (r) => zeroNaN(r.cacheHit[c.id])),
        design: line(design, (r) => zeroNaN(r.cacheHit[c.id])),
        format: pct,
        max: 1,
      });
    }
    out.push({
      key: "latency",
      title: `${metricLabel("latency_p95")} ${componentLabel("client")}`,
      baseline: line(baseline, (r) => r.logical.p95ms),
      design: line(design, (r) => r.logical.p95ms),
      format: ms,
    });
    return out;
  }, [spec, baseline, design, pct, ms]);

  const honesty = shown ? [...new Set(Object.values(shown.honesty))] : [];
  const checkPassed = check
    ? (() => {
        const seedPass = check.recordings.map((r) =>
          spec.targets.every((tg) => passes(tg, r.targets[tg.id] ?? Number.NaN)),
        );
        const rules = (spec.structural_rules ?? []).map((r) => ruleHolds(spec, r, check.edits));
        return { seedPass, rules, all: seedPass.every(Boolean) && rules.every(Boolean) };
      })()
    : undefined;
  const debriefOpen = checkPassed?.all === true || attempts >= DEBRIEF_AFTER;

  if (!workersSupported()) return <p className="error">{t("ui.error.no-worker")}</p>;

  return (
    <main className={sheet ? "lab sheet-open" : "lab"}>
      <nav className="top">
        <a href="#">{t("ui.nav.back")}</a>
        <span>{t("ui.progress.step", { current: stepIndex + 1, total: steps.length })}</span>
      </nav>
      <ol className="steps" aria-label={t("ui.progress.label")}>
        {steps.map((s, i) => (
          <li key={s} className={i < stepIndex ? "done" : i === stepIndex ? "now" : undefined}>
            {t(`ui.step.${s}`)}
          </li>
        ))}
      </ol>

      <header className="case">
        <h1>{spec.title}</h1>
        <p className="label">{t("ui.case.goal")}</p>
        <p>{spec.goal}</p>
        {baseline === undefined && (
          <button className="primary" onClick={playBaseline} disabled={running !== undefined}>
            {t("ui.case.play-baseline")}
          </button>
        )}
      </header>

      <section className="stage">
        <Topology
          spec={spec}
          recording={shown}
          time={time}
          editable={editable}
          onSelect={() => {
            setStep("tune");
            setSheet(true);
          }}
        />
        {running && (
          <p className="running" role="status">
            <span className="spinner" aria-hidden="true" /> {running}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {shown && (
          <div className="timeline">
            <button
              className="icon"
              onClick={() => (time >= end ? (setTime(0), setPlaying(true)) : setPlaying((p) => !p))}
            >
              {playing ? t("ui.play.pause") : t("ui.play.play")}
            </button>
            <input
              type="range"
              min={0}
              max={end}
              step={1}
              value={Math.round(time)}
              aria-label={t("ui.play.position")}
              onChange={(e) => {
                setPlaying(false);
                setTime(Number(e.target.value));
              }}
            />
            <span className="clock" aria-label={t("ui.play.time")}>
              {Math.round(time)} s
            </span>
            <select
              value={speed}
              aria-label={t("ui.play.speed")}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {SPEEDS.map((v) => (
                <option key={v} value={v}>
                  {t("ui.play.speed-value", { speed: v })}
                </option>
              ))}
            </select>
          </div>
        )}
        {honesty.length > 0 && (
          <div className="badges">
            {honesty.map((h) => (
              <HonestyBadge key={h} label={h} />
            ))}
          </div>
        )}
      </section>

      {baseline && (
        <section className="charts">
          {charts.map(({ key: k, ...c }) => (
            <Chart
              key={k}
              {...c}
              baselineLabel={baselineLabel}
              designLabel={designLabel}
              time={time}
            />
          ))}
        </section>
      )}

      {baseline && (
        <div className="actions">
          <button className="primary" onClick={() => (setStep("tune"), setSheet(true))}>
            {t("ui.play.to-tune")}
          </button>
          {edits.length > 0 && (
            <button onClick={playDesign} disabled={running !== undefined}>
              {t("ui.play.run-again")}
            </button>
          )}
          <button onClick={() => void runCheck()} disabled={running !== undefined}>
            {t("ui.check.run")}
          </button>
        </div>
      )}

      {check && checkPassed && (
        <section className="check" ref={checkRef}>
          <h2 className={checkPassed.all ? "pass" : "fail"}>
            {checkPassed.all ? t("ui.check.all-pass") : t("ui.check.some-fail")}
          </h2>
          <h3>{t("ui.check.targets")}</h3>
          <ul>
            {spec.targets.map((tg) => {
              const vals = check.recordings.map((r) => r.targets[tg.id] ?? Number.NaN);
              const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
              const ok = vals.every((v) => passes(tg, v));
              const node = tg.node
                ? componentLabel(spec.topology.nodes.find((n) => n.id === tg.node)?.type ?? "")
                : undefined;
              const vars = {
                metric: metricLabel(tg.metric),
                node: node ?? "",
                aggregate: t(`aggregate.${tg.aggregate}`).toLowerCase(),
                value: formatMetric(tg.metric, mean),
                op: opLabel(tg.op),
                target: formatMetric(tg.metric, tg.value),
              };
              return (
                <li key={tg.id} className={ok ? "pass" : "fail"}>
                  <strong>{ok ? t("ui.check.pass") : t("ui.check.fail")}</strong>{" "}
                  {t(node ? "ui.check.result-line-node" : "ui.check.result-line", vars)}
                  <small>
                    {t("ui.check.window", { from: tg.window.from_s, to: tg.window.to_s })}
                  </small>
                  <span>{ok ? tg.feedback_pass : tg.feedback_fail}</span>
                </li>
              );
            })}
          </ul>
          <p className="seeds">
            <strong>
              {t("ui.check.seeds", {
                passed: checkPassed.seedPass.filter(Boolean).length,
                total: SEEDS.length,
              })}
            </strong>
            <small>{t("ui.check.seeds.explain")}</small>
          </p>
          {(spec.structural_rules ?? []).length > 0 && (
            <>
              <h3>{t("ui.check.rules")}</h3>
              <ul>
                {(spec.structural_rules ?? []).map((r, i) => (
                  <li key={r.id} className={checkPassed.rules[i] ? "pass" : "fail"}>
                    <strong>
                      {checkPassed.rules[i] ? t("ui.check.pass") : t("ui.check.fail")}
                    </strong>{" "}
                    <span>{checkPassed.rules[i] ? r.feedback_pass : r.feedback_fail}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {(spec.hints ?? []).length > 0 && !checkPassed.all && (
            <div className="hints">
              {(spec.hints ?? []).slice(0, hints).map((h) => (
                <p key={h.tier}>
                  <strong>{t("ui.hint.title", { tier: h.tier })}</strong> {h.text}
                </p>
              ))}
              {hints < (spec.hints ?? []).length ? (
                <button onClick={() => setHints((n) => n + 1)}>{t("ui.hint.show")}</button>
              ) : (
                <p className="muted">{t("ui.hint.none-left")}</p>
              )}
            </div>
          )}
          {spec.debrief && (
            <div className="debrief">
              <h3>{t("ui.debrief.title")}</h3>
              {debriefOpen ? (
                <p>{spec.debrief}</p>
              ) : (
                <p className="muted">{t("ui.debrief.locked", { attempts: DEBRIEF_AFTER })}</p>
              )}
            </div>
          )}
        </section>
      )}

      <aside className={sheet ? "sheet open" : "sheet"} aria-label={t("ui.tune.title")}>
        <button
          className="handle"
          onClick={() => (setSheet((o) => !o), setStep("tune"))}
          aria-expanded={sheet}
        >
          {sheet ? t("ui.tune.close") : t("ui.tune.open")}
        </button>
        <h2>{t("ui.tune.title")}</h2>
        {spec.allowed_edits.map((a) => {
          const k = key(a.node, a.param);
          const original = originalValue(spec, a.node, a.param);
          const value = values[k] ?? original;
          const help = paramHelp(a.param);
          const type = spec.topology.nodes.find((n) => n.id === a.node)?.type ?? "";
          return (
            <label key={k} className="param">
              <span className="row">
                <span>
                  {paramLabel(a.param)} <small>{componentLabel(type)}</small>
                </span>
                <output>{formatParam(a.param, value)}</output>
              </span>
              <input
                type="range"
                min={a.min}
                max={a.max}
                step={a.max - a.min > 100 ? 10 : 1}
                value={value}
                onChange={(e) => setValues((v) => ({ ...v, [k]: Number(e.target.value) }))}
              />
              <small>
                {t("ui.tune.range", {
                  min: formatParam(a.param, a.min),
                  max: formatParam(a.param, a.max),
                })}{" "}
                · {t("ui.tune.original", { original: formatParam(a.param, original) })}
              </small>
              {help && <small className="muted">{help}</small>}
            </label>
          );
        })}
        <div className="sheet-actions">
          <button onClick={() => setValues({})} disabled={edits.length === 0}>
            {t("ui.tune.reset")}
          </button>
          <button
            className="primary"
            onClick={playDesign}
            disabled={running !== undefined || edits.length === 0}
          >
            {t("ui.play.run-again")}
          </button>
        </div>
        {edits.length === 0 && <p className="muted">{t("ui.tune.no-edits")}</p>}
      </aside>
    </main>
  );
}
