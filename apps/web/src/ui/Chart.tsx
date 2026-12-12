// One time-series chart (uPlot): the baseline and the learner's design over the case, an optional target
// line, and a cursor at the replay time.
import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

export interface ChartProps {
  title: string;
  /** Seconds 0..n-1. */
  baseline?: readonly number[];
  design?: readonly number[];
  baselineLabel: string;
  designLabel: string;
  target?: number;
  /** The target's window, shaded. */
  window?: { from: number; to: number };
  time: number;
  format: (v: number) => string;
  max?: number;
}

const COLORS = { baseline: "#94a3b8", design: "#0f766e", target: "#dc2626", cursor: "#0f172a" };

export function Chart(props: ChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const timeRef = useRef(props.time);
  timeRef.current = props.time;

  const { baseline, design, target, window: win, max, format } = props;

  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    const n = Math.max(baseline?.length ?? 0, design?.length ?? 0);
    const xs = Array.from({ length: n }, (_, i) => i);
    const data: uPlot.AlignedData = [xs, baseline ? [...baseline] : xs.map(() => null)];
    const series: uPlot.Series[] = [
      {},
      {
        label: props.baselineLabel,
        stroke: COLORS.baseline,
        width: 2,
        show: baseline !== undefined,
      },
    ];
    if (design) {
      data.push([...design]);
      series.push({ label: props.designLabel, stroke: COLORS.design, width: 2.5 });
    }
    const draw = (u: uPlot): void => {
      const ctx = u.ctx;
      ctx.save();
      if (win) {
        const x0 = u.valToPos(win.from, "x", true);
        const x1 = u.valToPos(Math.min(win.to, n - 1), "x", true);
        ctx.fillStyle = "rgba(15, 118, 110, 0.07)";
        ctx.fillRect(x0, u.bbox.top, x1 - x0, u.bbox.height);
      }
      if (target !== undefined) {
        const y = u.valToPos(target, "y", true);
        ctx.strokeStyle = COLORS.target;
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.5 * devicePixelRatio;
        ctx.beginPath();
        ctx.moveTo(u.bbox.left, y);
        ctx.lineTo(u.bbox.left + u.bbox.width, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const x = u.valToPos(timeRef.current, "x", true);
      ctx.strokeStyle = COLORS.cursor;
      ctx.lineWidth = 1 * devicePixelRatio;
      ctx.beginPath();
      ctx.moveTo(x, u.bbox.top);
      ctx.lineTo(x, u.bbox.top + u.bbox.height);
      ctx.stroke();
      ctx.restore();
    };
    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: 170,
      legend: { show: true, live: false },
      cursor: { show: false },
      scales: {
        x: { time: false },
        y: {
          range: (_u, lo, hi) => [0, Math.max(max ?? 0, hi, target ?? 0) * (max ? 1 : 1.1) || 1],
        },
      },
      axes: [
        { size: 28, values: (_u, vals) => vals.map((v) => `${v}s`) },
        { size: 52, values: (_u, vals) => vals.map((v) => format(v)) },
      ],
      series,
      hooks: { draw: [draw] },
    };
    plot.current?.destroy();
    plot.current = new uPlot(opts, data, el);
    const ro = new ResizeObserver(() =>
      plot.current?.setSize({ width: el.clientWidth, height: 170 }),
    );
    ro.observe(el);
    return () => {
      ro.disconnect();
      plot.current?.destroy();
      plot.current = null;
    };
  }, [baseline, design, target, win, max, format, props.baselineLabel, props.designLabel]);

  useEffect(() => {
    plot.current?.redraw(false, false);
  }, [props.time]);

  return (
    <figure className="chart">
      <figcaption>{props.title}</figcaption>
      <div ref={host} />
    </figure>
  );
}
