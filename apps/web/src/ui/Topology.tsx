// Hand-written SVG topology (ADR 0005): columns by call depth from the clients, nodes coloured by their
// state at the replay time, with the state as a word as well as a colour.
import { componentLabel, formatMetric, t } from "../i18n.ts";
import type { LabSpec, Recording } from "../sim/types.ts";
import { stateAt, type NodeState } from "./state.ts";

const W = 360;
const NODE_W = 104;
const NODE_H = 64;

interface Placed {
  id: string;
  type: string;
  x: number;
  y: number;
}

function layout(spec: LabSpec, height: number): Placed[] {
  const depth = new Map<string, number>();
  const roots = spec.topology.nodes.filter((n) => n.type === "client").map((n) => n.id);
  for (const r of roots) depth.set(r, 0);
  let frontier = roots;
  while (frontier.length > 0) {
    const nextFrontier: string[] = [];
    for (const [from, to] of spec.topology.edges) {
      if (frontier.includes(from) && !depth.has(to)) {
        depth.set(to, (depth.get(from) ?? 0) + 1);
        nextFrontier.push(to);
      }
    }
    frontier = nextFrontier;
  }
  const columns = Math.max(...[...depth.values(), 0]) + 1;
  const byColumn = new Map<number, string[]>();
  for (const node of spec.topology.nodes) {
    const d = depth.get(node.id) ?? columns - 1;
    byColumn.set(d, [...(byColumn.get(d) ?? []), node.id]);
  }
  const step = columns > 1 ? (W - NODE_W - 8) / (columns - 1) : 0;
  return spec.topology.nodes.map((node) => {
    const d = depth.get(node.id) ?? columns - 1;
    const col = byColumn.get(d) ?? [node.id];
    const i = col.indexOf(node.id);
    const gap = height / col.length;
    return { id: node.id, type: node.type, x: 4 + d * step, y: gap * i + (gap - NODE_H) / 2 };
  });
}

function reading(rec: Recording, node: Placed, at: number): string {
  const s = Math.max(0, Math.min(Math.floor(at), Math.floor(rec.endTime) - 1));
  const win = (values: readonly number[]): number => {
    let sum = 0;
    let n = 0;
    for (let i = Math.max(0, s - 4); i <= s; i++) {
      const v = values[i] as number;
      if (!Number.isNaN(v)) {
        sum += v;
        n++;
      }
    }
    return n === 0 ? Number.NaN : sum / n;
  };
  if (node.type === "client") return formatMetric("offered_rps", win(rec.logical.offeredRps));
  if (node.type === "cache") {
    const hit = rec.cacheHit[node.id];
    return hit === undefined ? "" : formatMetric("cache_hit_ratio", win(hit));
  }
  const series = rec.nodes[node.id];
  return series === undefined ? "" : formatMetric("utilization", win(series.utilization));
}

export interface TopologyProps {
  spec: LabSpec;
  recording: Recording | undefined;
  time: number;
  /** Nodes the learner can edit: tapping one opens the tune sheet. */
  editable: ReadonlySet<string>;
  onSelect: (nodeId: string) => void;
}

export function Topology({ spec, recording, time, editable, onSelect }: TopologyProps) {
  const height = 220;
  const placed = layout(spec, height);
  const at = new Map(placed.map((p) => [p.id, p]));
  const states = new Map<string, NodeState | undefined>(
    placed.map((p) => [p.id, recording && stateAt(recording, p.id, p.type, time)]),
  );
  return (
    <svg className="topology" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={spec.title}>
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path d="M0,0 L10,5 L0,10 z" className="arrowhead" />
        </marker>
      </defs>
      {spec.topology.edges.map(([from, to]) => {
        const a = at.get(from);
        const b = at.get(to);
        if (a === undefined || b === undefined) return null;
        return (
          <line
            key={`${from}-${to}`}
            className="edge"
            x1={a.x + NODE_W}
            y1={a.y + NODE_H / 2}
            x2={b.x - 2}
            y2={b.y + NODE_H / 2}
            markerEnd="url(#arrow)"
          />
        );
      })}
      {placed.map((p) => {
        const state = states.get(p.id);
        const label = componentLabel(p.type);
        const stateWord = state === undefined ? "" : t(`state.${state}`);
        const canEdit = editable.has(p.id);
        return (
          <g
            key={p.id}
            className={`node ${state ?? "idle"}${canEdit ? " editable" : ""}`}
            transform={`translate(${p.x},${p.y})`}
            role={canEdit ? "button" : undefined}
            tabIndex={canEdit ? 0 : undefined}
            aria-label={state ? t("ui.node.aria", { node: label, state: stateWord }) : label}
            onClick={canEdit ? () => onSelect(p.id) : undefined}
            onKeyDown={
              canEdit ? (e) => (e.key === "Enter" || e.key === " ") && onSelect(p.id) : undefined
            }
          >
            <rect width={NODE_W} height={NODE_H} rx="12" />
            <text x={NODE_W / 2} y="21" className="name">
              {label}
              {canEdit ? " ✎" : ""}
            </text>
            <text x={NODE_W / 2} y="39" className="value">
              {recording ? reading(recording, p, time) : ""}
            </text>
            <text x={NODE_W / 2} y="55" className="state">
              {stateWord}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
