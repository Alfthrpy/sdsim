import { useEffect, useRef, type CSSProperties, type ReactElement } from "react";
import { num, pct, t as tr } from "../i18n.ts";
import { S } from "../strings.ts";
import { useReducedMotion } from "../ui/useMedia.ts";
import { useWidth } from "../ui/useWidth.ts";
import type { PlaySeries } from "./types.ts";
import { clientView, nodeView, recent, type NodeState } from "./view.ts";

type Pt = [number, number];
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Edge {
  pts: Pt[];
  len: number;
  /** Which series edge feeds it, and how many parallel lines share that series (even split). */
  key: string;
  share: number;
}

/** Dots per request per second: a line carrying r req/s spawns r x SPAWN dots a second. */
const SPAWN = 0.12;
/** Dot speed in screen pixels per real second; it never follows the simulation clock. */
const SPEED = 80;

const segLen = (pts: Pt[]): number =>
  pts.slice(1).reduce((a, q, k) => {
    const p = pts[k] as Pt;
    return a + Math.hypot(q[0] - p[0], q[1] - p[1]);
  }, 0);

function pointAt(pts: Pt[], s: number): Pt {
  let left = s;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1] as Pt;
    const b = pts[k] as Pt;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= l || k === pts.length - 1) {
      const f = l === 0 ? 0 : Math.min(1, left / l);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    left -= l;
  }
  return pts[0] as Pt;
}

interface Layout {
  W: number;
  H: number;
  users: Box;
  apps: Box[];
  db: Box;
  edges: Edge[];
  narrow: boolean;
}

function layout(W: number, appCount: number): Layout {
  const narrow = W < 540;
  const mk = (pts: Pt[], key: string): Edge => ({ pts, len: segLen(pts), key, share: appCount });
  if (!narrow) {
    const H = 312;
    const users: Box = { x: 0, y: H / 2 - 36, w: 112, h: 72 };
    const db: Box = { x: W - 212, y: 16, w: 212, h: H - 32 };
    const aw = 136;
    const ah = 72;
    const ax = Math.round(users.w + (db.x - users.w - aw) / 2);
    const gap = (H - 16 - appCount * ah) / Math.max(1, appCount - 1);
    const apps = Array.from({ length: appCount }, (_, i) => ({
      x: ax,
      y: 8 + i * (ah + gap),
      w: aw,
      h: ah,
    }));
    const g = 20;
    const edges: Edge[] = [];
    apps.forEach((b) => {
      const cy = b.y + b.h / 2;
      const uy = users.y + users.h / 2;
      edges.push(
        mk(
          [
            [users.x + users.w, uy],
            [users.x + users.w + g, uy],
            [b.x - g, cy],
            [b.x, cy],
          ],
          "in",
        ),
      );
    });
    apps.forEach((b, i) => {
      const cy = b.y + b.h / 2;
      const py = db.y + db.h / 2 + (i - (appCount - 1) / 2) * 34;
      edges.push(
        mk(
          [
            [b.x + b.w, cy],
            [b.x + b.w + g, cy],
            [db.x - g, py],
            [db.x, py],
          ],
          "out",
        ),
      );
    });
    return { W, H, users, apps, db, edges, narrow };
  }
  const users: Box = { x: W / 2 - 84, y: 0, w: 168, h: 66 };
  const gapX = 8;
  const aw = (W - gapX * (appCount - 1)) / appCount;
  const apps = Array.from({ length: appCount }, (_, i) => ({
    x: i * (aw + gapX),
    y: 132,
    w: aw,
    h: 88,
  }));
  const db: Box = { x: 0, y: 300, w: W, h: 210 };
  const H = db.y + db.h;
  const edges: Edge[] = [];
  const g = 18;
  apps.forEach((b) => {
    const cx = b.x + b.w / 2;
    const ux = users.x + users.w / 2;
    edges.push(
      mk(
        [
          [ux, users.y + users.h],
          [ux, users.y + users.h + g],
          [cx, b.y - g],
          [cx, b.y],
        ],
        "in",
      ),
    );
  });
  apps.forEach((b, i) => {
    const cx = b.x + b.w / 2;
    const px = W / 2 + (i - (appCount - 1) / 2) * 44;
    edges.push(
      mk(
        [
          [cx, b.y + b.h],
          [cx, b.y + b.h + g],
          [px, db.y - g],
          [px, db.y],
        ],
        "out",
      ),
    );
  });
  return { W, H, users, apps, db, edges, narrow };
}

const pos = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });
const stateTag = (s: NodeState): string =>
  s === "ok" ? "tag ok" : s === "strained" ? "tag warn" : "tag bad";

function StateTag({ s }: { s: NodeState }): ReactElement {
  return (
    <span className={stateTag(s)} title={tr(`state.${s}.explain`)}>
      {tr(`state.${s}`)}
    </span>
  );
}

export interface SceneProps {
  series: PlaySeries;
  t: number;
  playing: boolean;
  /** Ids from the lab's topology, and the app's instance count (even split across instances). */
  users: string;
  app: string;
  db: string;
  instances: number;
  /** Share of requests that are writes, from the lab's traffic; colours that share of the dots. */
  writeShare: number;
  cores: number;
}

export function Scene(props: SceneProps): ReactElement {
  const { series, t, playing, instances, cores } = props;
  const [wrapRef, W] = useWidth<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const L = layout(Math.max(W, 300), instances);
  const inKey = `${props.users}->${props.app}`;
  const outKey = `${props.app}->${props.db}`;
  const rates = { in: recent(series.edges[inKey], t, 2), out: recent(series.edges[outKey], t, 2) };
  const live = useRef({ rates, playing, L, reduced });
  live.current = { rates, playing, L, reduced };
  const ws = Math.min(1, Math.max(0, props.writeShare));
  // The n-th dot is a write when the running count of writes (n x share) steps up: exactly `ws` of the dots.
  const isWrite = (n: number): boolean => Math.floor(n * ws) !== Math.floor((n - 1) * ws);

  // Particle layer: one canvas behind the nodes. Dots are spawned in proportion to each line's current rate.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || W === 0) return;
    const ctx = canvas.getContext("2d");
    if (ctx === null) return;
    const css = getComputedStyle(document.documentElement);
    const colRead = css.getPropertyValue("--acc").trim() || "#7cc4ff";
    const colWrite = css.getPropertyValue("--warn").trim() || "#f2b24a";
    let dots: Array<Array<{ s: number; w: boolean }>> = [];
    let acc: number[] = [];
    let count: number[] = [];
    let lastKey = "";
    let raf = 0;
    let prev = performance.now();
    const seed = (): void => {
      const { L: l, rates: r } = live.current;
      dots = l.edges.map((e, k) => {
        const rate = r[e.key as "in" | "out"] / e.share;
        const n = Math.round((rate * SPAWN * e.len) / SPEED);
        return Array.from({ length: n }, (_, j) => ({
          s: (e.len * (j + 0.5)) / Math.max(1, n),
          w: isWrite(j + k + 1),
        }));
      });
      acc = l.edges.map(() => 0);
      count = l.edges.map(() => 0);
    };
    const frame = (now: number): void => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const { L: l, rates: r, playing: on, reduced: still } = live.current;
      // Reduced motion draws still dots spaced by the current rate, so it reseeds only when a rate changes.
      const key = `${l.W}:${l.H}:${l.edges.length}${still ? `:${r.in.toFixed(1)}:${r.out.toFixed(1)}` : ""}`;
      let dirty = on && !still;
      if (key !== lastKey) {
        dirty = true;
        lastKey = key;
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(l.W * dpr) || canvas.height !== Math.round(l.H * dpr)) {
          canvas.width = Math.round(l.W * dpr);
          canvas.height = Math.round(l.H * dpr);
          canvas.style.width = `${l.W}px`;
          canvas.style.height = `${l.H}px`;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        seed();
      }
      if (on && !still) {
        l.edges.forEach((e, k) => {
          const rate = r[e.key as "in" | "out"] / e.share;
          const list = dots[k] ?? [];
          acc[k] = (acc[k] ?? 0) + rate * SPAWN * dt;
          while ((acc[k] ?? 0) >= 1) {
            acc[k] = (acc[k] ?? 0) - 1;
            count[k] = (count[k] ?? 0) + 1;
            list.push({ s: 0, w: isWrite(count[k] ?? 0) });
          }
          for (const d of list) d.s += SPEED * dt;
          dots[k] = list.filter((d) => d.s <= e.len);
        });
      }
      if (!dirty) {
        raf = requestAnimationFrame(frame);
        return;
      }
      ctx.clearRect(0, 0, l.W, l.H);
      l.edges.forEach((e, k) => {
        for (const d of dots[k] ?? []) {
          const [x, y] = pointAt(e.pts, d.s);
          ctx.beginPath();
          ctx.arc(x, y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = d.w ? colWrite : colRead;
          ctx.fill();
        }
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [W, series, ws]);

  const client = clientView(series, inKey, t);
  const app = nodeView(series, props.app, t);
  const db = nodeView(series, props.db, t);
  const perApp = {
    busy: app.busy / instances,
    slots: app.slots / instances,
    queue: app.queue / instances,
  };
  const busyCores = Math.min(cores, Math.round(db.busy));
  const d = (pts: Pt[]): string =>
    `M ${pts.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(" L ")}`;
  const qMax = Math.max(8, db.slots * 4);

  return (
    <div ref={wrapRef}>
      {W > 0 && (
        <div
          className="scene"
          style={{ width: L.W, height: L.H }}
          role="img"
          aria-label={S.lab.sceneAria(Math.round(client.rate), tr(`state.${db.state}`))}
        >
          <svg
            className="edges"
            width={L.W}
            height={L.H}
            viewBox={`0 0 ${L.W} ${L.H}`}
            aria-hidden="true"
          >
            {L.edges.map((e, k) => (
              <path
                key={k}
                d={d(e.pts)}
                fill="none"
                stroke="var(--line2)"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            ))}
          </svg>
          <canvas ref={canvasRef} aria-hidden="true" />
          <div className={`node snode st-${client.state}`} style={pos(L.users)}>
            <div className="row1">
              <b>{tr("component.client")}</b>
            </div>
            <span>{S.lab.rate(Math.round(client.rate))}</span>
            {client.failed >= 0.5 && (
              <span className="fail">{S.lab.failed(Math.round(client.failed))}</span>
            )}
          </div>
          {L.apps.map((b, i) => (
            <div key={i} className={`node snode st-${app.state}`} style={pos(b)}>
              <div className="row1">
                <b>{`${tr("component.api-server")} ${i + 1}`}</b>
              </div>
              <span>{S.lab.threads(Math.round(perApp.busy), Math.round(perApp.slots))}</span>
              <div className="meter" aria-hidden="true">
                <b
                  style={{
                    width: `${Math.round((perApp.busy / Math.max(1, perApp.slots)) * 100)}%`,
                  }}
                />
              </div>
              {perApp.queue >= 1 ? (
                <span style={{ color: "var(--warn)", display: "block", marginTop: 4 }}>
                  {S.lab.waiting(num(perApp.queue))}
                </span>
              ) : null}
            </div>
          ))}
          <div
            className={`node snode st-${db.state}`}
            style={{ ...pos(L.db), display: "flex", flexDirection: "column", gap: 10, padding: 14 }}
          >
            <div className="row1">
              <b>{tr("component.db")}</b>
              <StateTag s={db.state} />
            </div>
            <div
              style={{
                display: "flex",
                gap: 14,
                alignItems: "flex-start",
                justifyContent: "space-between",
              }}
            >
              <div
                className={cores > 16 ? "cells many" : "cells"}
                role="img"
                aria-label={S.lab.cellsAria(busyCores, cores)}
              >
                {Array.from({ length: cores }, (_, k) => (
                  <i key={k} className={k < busyCores ? "on" : undefined} />
                ))}
              </div>
              <span style={{ lineHeight: 1.5, textAlign: "right" }}>
                {S.lab.dbCores(cores)}
                <br />
                {pct(db.util)}
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: "auto" }}>
              <span>{db.queue >= 0.5 ? S.lab.dbQueue(num(db.queue)) : S.lab.dbQueueNone}</span>
              <div className="meter q" aria-hidden="true">
                <b style={{ width: `${Math.min(100, (db.queue / qMax) * 100)}%` }} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
