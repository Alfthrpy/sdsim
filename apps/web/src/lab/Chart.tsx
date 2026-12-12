import { useMemo, useState, type PointerEvent, type ReactElement } from "react";
import { useWidth } from "../ui/useWidth.ts";

export interface ChartSeries {
  label: string;
  values: number[];
  color: string;
  width?: number;
}

export interface ChartProps {
  /** One value per bin of `binS` seconds. */
  series: ChartSeries[];
  binS: number;
  end: number;
  yMax: number;
  format: (v: number) => string;
  ticks: number[];
  limit?: { value: number; label: string };
  window?: { from: number; to: number; label: string };
  marks?: Array<{ at: number; label: string }>;
  t: number;
  aria: string;
  onSeek?: (t: number) => void;
}

const H = 200;
const PAD = { l: 44, r: 8, t: 12, b: 26 };

/** A small line chart over simulated time: recessive axes, one y-scale, a playhead and a hover readout. */
export function Chart(props: ChartProps): ReactElement {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const { binS, end, yMax } = props;
  const iw = Math.max(10, W - PAD.l - PAD.r);
  const ih = H - PAD.t - PAD.b;
  const x = (s: number): number => PAD.l + (s / end) * iw;
  const y = (v: number): number => PAD.t + ih - (Math.min(v, yMax) / yMax) * ih;
  const lines = useMemo(
    () =>
      props.series.map((s) =>
        s.values
          .map((v, i) => `${x(Math.min(end, (i + 0.5) * binS)).toFixed(1)},${y(v).toFixed(1)}`)
          .join(" "),
      ),
    [props.series, W, yMax, end, binS],
  );
  const bin = hover === null ? null : Math.min(Math.floor(hover / binS), Math.ceil(end / binS) - 1);
  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    const s = ((e.clientX - r.left - PAD.l) / iw) * end;
    setHover(s < 0 || s > end ? null : s);
  };
  const xTicks = [0, ...(props.marks ?? []).map((m) => m.at), end];
  return (
    <div className="chart" ref={ref}>
      {W > 0 && (
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={props.aria}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => {
            if (props.onSeek === undefined) return;
            const r = e.currentTarget.getBoundingClientRect();
            const s = ((e.clientX - r.left - PAD.l) / iw) * end;
            if (s >= 0 && s <= end) props.onSeek(s);
          }}
          style={{ cursor: props.onSeek !== undefined ? "pointer" : undefined }}
        >
          {props.window !== undefined && (
            <>
              <rect
                x={x(props.window.from)}
                y={PAD.t}
                width={x(props.window.to) - x(props.window.from)}
                height={ih}
                fill="var(--bg3)"
              />
              <text x={x(props.window.from) + 6} y={PAD.t + 14}>
                {props.window.label}
              </text>
            </>
          )}
          {props.ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={PAD.l + iw} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={PAD.l - 6} y={y(v) + 4} textAnchor="end">
                {props.format(v)}
              </text>
            </g>
          ))}
          {(props.marks ?? []).map((m) => (
            <line
              key={m.at}
              x1={x(m.at)}
              x2={x(m.at)}
              y1={PAD.t}
              y2={PAD.t + ih}
              stroke="var(--faint)"
              strokeDasharray="2 3"
            />
          ))}
          {props.limit !== undefined && (
            <line
              x1={PAD.l}
              x2={PAD.l + iw}
              y1={y(props.limit.value)}
              y2={y(props.limit.value)}
              stroke="var(--warn)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
          )}
          {lines.map((pts, k) => (
            <polyline
              key={props.series[k]?.label ?? k}
              points={pts}
              fill="none"
              stroke={props.series[k]?.color}
              strokeWidth={props.series[k]?.width ?? 2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {/* The playhead: a soft line with a cap, so it never reads as a data line dropping to zero. */}
          <line
            x1={x(props.t)}
            x2={x(props.t)}
            y1={PAD.t}
            y2={PAD.t + ih}
            stroke="var(--ink)"
            strokeOpacity={0.35}
            strokeWidth={1}
          />
          <path
            d={`M ${(x(props.t) - 5).toFixed(1)} ${PAD.t - 6} h 10 l -5 6 z`}
            fill="var(--ink)"
            opacity={0.7}
          />
          {xTicks.map((s, k) => (
            <text
              key={k}
              x={x(s)}
              y={H - 8}
              textAnchor={k === 0 ? "start" : k === xTicks.length - 1 ? "end" : "middle"}
            >
              {k === 0
                ? "0"
                : k === xTicks.length - 1
                  ? `${s} s`
                  : `${s} ${props.marks?.[k - 1]?.label ?? ""}`}
            </text>
          ))}
          {bin !== null && (
            <g pointerEvents="none">
              <line
                x1={x((bin + 0.5) * binS)}
                x2={x((bin + 0.5) * binS)}
                y1={PAD.t}
                y2={PAD.t + ih}
                stroke="var(--dim)"
                strokeDasharray="3 3"
              />
              {props.series.map((s) => {
                const v = s.values[bin];
                return v === undefined ? null : (
                  <circle
                    key={s.label}
                    cx={x((bin + 0.5) * binS)}
                    cy={y(v)}
                    r={4}
                    fill={s.color}
                    stroke="var(--bg2)"
                    strokeWidth={2}
                  />
                );
              })}
            </g>
          )}
        </svg>
      )}
      {bin !== null && W > 0 && (
        <div
          className="tip"
          style={{ left: Math.min(W - 180, Math.max(0, x((bin + 0.5) * binS) + 10)) }}
        >
          <div className="dim">
            {bin * binS}–{Math.min(end, (bin + 1) * binS)} s
          </div>
          {props.series.map((s) => (
            <div key={s.label}>
              <span className="dot" style={{ background: s.color }} />
              {s.label}: {s.values[bin] === undefined ? "—" : props.format(s.values[bin] as number)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
