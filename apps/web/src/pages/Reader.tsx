import { AnimatePresence, motion } from "motion/react";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { conceptNumber, type Block, type Concept, type Source } from "../content.ts";
import { ILLUS } from "../illus/illus.js";
import { href } from "../router.ts";
import { updateConcept, type Progress } from "../store.ts";
import { S } from "../strings.ts";
import { ConceptHead } from "../ui/ConceptHead.tsx";
import { IArrow, ILeft, IPause, IPlay, IRestart, IRight } from "../ui/icons.tsx";
import { useReducedMotion } from "../ui/useMedia.ts";
import { useWidth } from "../ui/useWidth.ts";

interface Pop {
  source: Source;
  n: string;
  x: number;
  y: number;
}

export function Reader({
  concept,
  section,
  progress,
}: {
  concept: Concept;
  section?: number;
  progress: Progress;
}): ReactElement {
  const total = concept.sections.length;
  const i = Math.min(Math.max(section ?? 0, 0), total - 1);
  const s = concept.sections[i];
  const num = conceptNumber(concept.id);
  const p = progress.concepts[concept.id];
  const prevI = useRef(i);
  const dir = i >= prevI.current ? 1 : -1;
  const [pop, setPop] = useState<Pop | null>(null);
  const last = i === total - 1;

  useEffect(() => {
    prevI.current = i;
    updateConcept(concept.id, (q) => ({
      ...q,
      sec: Math.max(q.sec ?? 0, i),
      read: q.read === true || i === total - 1,
    }));
    setPop(null);
    window.scrollTo({ top: 0 });
  }, [concept.id, i, total]);

  useEffect(() => {
    if (pop === null) return;
    const close = (e: Event): void => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e.target instanceof Element && e.target.closest(".pop, sup.fn")) return;
      setPop(null);
    };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("pointerdown", close);
    };
  }, [pop]);

  const onArticleClick = (e: MouseEvent): void => {
    const b = (e.target as Element).closest("sup.fn button");
    if (!(b instanceof HTMLElement)) return;
    const source = concept.sources.find((x) => x.id === b.dataset["s"]);
    if (source === undefined) return;
    const r = b.getBoundingClientRect();
    const x = Math.min(
      Math.max(8, r.left + window.scrollX - 20),
      window.scrollX + document.documentElement.clientWidth - 336,
    );
    setPop((cur) =>
      cur?.source.id === source.id
        ? null
        : { source, n: b.textContent ?? "", x, y: r.bottom + window.scrollY + 8 },
    );
  };

  if (s === undefined) return <></>;

  return (
    <article className="reader" onClick={onArticleClick}>
      <ConceptHead
        concept={concept}
        p={p}
        here="read"
        kicker={<span className="k">{S.reader.kicker(num)}</span>}
      />
      <div
        className="segs"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={i + 1}
        aria-label={S.reader.section(i + 1, total)}
      >
        {concept.sections.map((sec, k) => (
          <i key={sec.title}>
            <motion.b
              initial={false}
              animate={{ scaleX: k <= i ? 1 : 0 }}
              transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
            />
          </i>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={i}
          initial={{ opacity: 0, x: 18 * dir }}
          animate={{ opacity: 1, x: 0, transition: { duration: 0.3, ease: [0.2, 0.7, 0.2, 1] } }}
          exit={{ opacity: 0, x: -12 * dir, transition: { duration: 0.12 } }}
        >
          <div className="k" style={{ marginBottom: 6 }}>
            {S.reader.section(i + 1, total)}
          </div>
          <h2 style={{ marginBottom: 14 }}>{s.title}</h2>
          {i === 0 && concept.objectives.length > 0 && (
            <div className="panel" style={{ padding: "14px 18px", margin: "0 0 18px" }}>
              <div className="k" style={{ marginBottom: 6 }}>
                {S.reader.objectives}
              </div>
              <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14, color: "var(--dim)" }}>
                {concept.objectives.map((o) => (
                  <li key={o} style={{ marginTop: 4 }}>
                    {o}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <SectionBody
            blocks={s.blocks}
            illus={`${concept.id}:${i}`}
            figure={S.reader.figure(String(Number(num)), i + 1)}
          />
        </motion.div>
      </AnimatePresence>

      <div className="panel cnav">
        <div>
          <div className="k">{last ? S.reader.lastLabel : S.reader.nextLabel}</div>
          <div style={{ fontWeight: 600, marginTop: 4 }}>
            {last ? S.steps.quiz : concept.sections[i + 1]?.title}
          </div>
        </div>
        <div className="btns">
          {i > 0 && (
            <a className="btn" href={href({ name: "read", id: concept.id, section: i - 1 })}>
              <ILeft />
              {S.reader.prev}
            </a>
          )}
          <a
            className="btn pri"
            href={
              last
                ? href({ name: "quiz", id: concept.id })
                : href({ name: "read", id: concept.id, section: i + 1 })
            }
          >
            {last ? S.reader.toQuiz : S.reader.next}
            <IArrow />
          </a>
        </div>
      </div>

      {(concept.sources.length > 0 || concept.attribution !== null) && (
        <div className="srcs">
          {concept.sources.length > 0 && (
            <details>
              <summary>{S.reader.sources(concept.sources.length)}</summary>
              <ol>
                {concept.sources.map((src) => (
                  <li key={src.id}>
                    {src.url !== undefined ? (
                      <a href={src.url} target="_blank" rel="noopener noreferrer">
                        {src.title}
                      </a>
                    ) : (
                      src.title
                    )}
                    {src.publisher !== undefined && <span>, {src.publisher}</span>}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {concept.attribution !== null && (
            <p className="attr">{attribution(concept.attribution)}</p>
          )}
        </div>
      )}

      <AnimatePresence>
        {pop !== null && (
          <motion.div
            className="pop"
            role="dialog"
            aria-label={S.reader.source(Number(pop.n))}
            style={{ left: pop.x, top: pop.y, position: "absolute" }}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
          >
            <div className="k" style={{ marginBottom: 4 }}>
              {S.reader.source(Number(pop.n))}
            </div>
            <div style={{ fontWeight: 600 }}>{pop.source.title}</div>
            {pop.source.publisher !== undefined && (
              <div className="dim">{pop.source.publisher}</div>
            )}
            {pop.source.url !== undefined && (
              <a
                href={pop.source.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: "inline-block", marginTop: 6 }}
              >
                {S.reader.open} ↗
              </a>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

/** "*Title* by X, CC BY 4.0, https://…" as text with the title in italics and the address as a link. */
function attribution(text: string): ReactNode[] {
  const parts = text.split(/(\*[^*]+\*|https?:\/\/[^\s,)]+[^\s,.)])/g);
  return parts.map((part, k) => {
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2)
      return <em key={k}>{part.slice(1, -1)}</em>;
    if (/^https?:\/\//.test(part))
      return (
        <a key={k} href={part} target="_blank" rel="noopener noreferrer">
          {part}
        </a>
      );
    return <Fragment key={k}>{part}</Fragment>;
  });
}

/** The section's blocks; the illustration for the section, if any, goes after its first paragraph. */
function SectionBody({
  blocks,
  illus,
  figure,
}: {
  blocks: Block[];
  illus: string;
  figure: string;
}): ReactElement {
  const ill = ILLUS[illus] !== undefined;
  let placed = !ill;
  const out: ReactElement[] = [];
  blocks.forEach((b, k) => {
    if (b.t === "seq") out.push(<SeqDiagram key={k} block={b} />);
    else if (b.t === "flow") out.push(<FlowDiagram key={k} block={b} />);
    else if (!placed && b.html.includes("</p>")) {
      const cut = b.html.indexOf("</p>") + 4;
      out.push(
        <div
          key={`${k}a`}
          className="prose"
          dangerouslySetInnerHTML={{ __html: b.html.slice(0, cut) }}
        />,
      );
      out.push(<Illustration key={`${k}i`} k={illus} label={figure} />);
      out.push(
        <div
          key={`${k}b`}
          className="prose"
          dangerouslySetInnerHTML={{ __html: b.html.slice(cut) }}
        />,
      );
      placed = true;
    } else out.push(<div key={k} className="prose" dangerouslySetInnerHTML={{ __html: b.html }} />);
  });
  if (!placed) out.push(<Illustration key="ill" k={illus} label={figure} />);
  return <>{out}</>;
}

const strip = (svg: string): string =>
  svg.replace(/<g class="mv">[\s\S]*?<\/g>/g, "").replace(/<animate[^>]*\/>/g, "");

/** A lesson illustration: a few frames that build up step by step, each with its caption. */
export function Illustration({ k, label }: { k: string; label: string }): ReactElement | null {
  const d = ILLUS[k];
  const [i, setI] = useState(0);
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]));
  const reduced = useReducedMotion();
  if (d === undefined) return null;
  const n = d.frames.length;
  const frame = d.frames[i] ?? d.frames[0];
  if (frame === undefined) return null;
  const show = (j: number): void => {
    setI(j);
    setSeen((s) => new Set(s).add(j));
  };
  const lastFrame = i === n - 1;
  return (
    <figure className="fig2">
      <div className="fighead">
        <span className="k">{label}</span>
        {n > 1 && <span className="tag">{S.reader.stepOf(i + 1, n)}</span>}
      </div>
      <svg
        key={i}
        className="ill"
        viewBox={`0 0 400 ${d.h}`}
        role="img"
        aria-label={d.alt}
        dangerouslySetInnerHTML={{ __html: reduced ? strip(frame.svg) : frame.svg }}
      />
      <figcaption aria-live="polite">{frame.cap}</figcaption>
      <div className="fignav">
        {n > 1 ? (
          <>
            <button
              className="icon-btn"
              type="button"
              onClick={() => show(i - 1)}
              disabled={i === 0}
              aria-label={S.reader.prevStep}
            >
              <ILeft />
            </button>
            <div className="dots">
              {d.frames.map((_, j) => (
                <button
                  key={j}
                  type="button"
                  onClick={() => show(j)}
                  className={seen.has(j) ? "seen" : undefined}
                  aria-current={j === i ? "true" : undefined}
                  aria-label={S.reader.goStep(j + 1, n)}
                >
                  <i />
                </button>
              ))}
            </div>
            <button
              className={lastFrame ? "icon-btn" : "btn sm pri"}
              type="button"
              onClick={() => show(lastFrame ? 0 : i + 1)}
              aria-label={lastFrame ? S.reader.replay : S.reader.nextStep}
            >
              {lastFrame ? (
                <IRestart />
              ) : (
                <>
                  {S.reader.next}
                  <IRight />
                </>
              )}
            </button>
          </>
        ) : (
          <button
            className="btn sm"
            type="button"
            onClick={() => show(0)}
            style={{ marginLeft: "auto" }}
          >
            <IRestart />
            {S.reader.replayShort}
          </button>
        )}
      </div>
    </figure>
  );
}

function wrapText(s: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of s.split(" ")) {
    if (`${line} ${w}`.trim().length > max && line !== "") {
      out.push(line);
      line = w;
    } else line = `${line} ${w}`.trim();
  }
  if (line !== "") out.push(line);
  return out;
}

/** The lesson's sequence diagram, drawn from its source: tap a line or play the whole order. */
function SeqDiagram({ block }: { block: Extract<Block, { t: "seq" }> }): ReactElement {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [k, setK] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const reduced = useReducedMotion();
  const { parts, msgs } = block;
  const col = (key: string): number => parts.findIndex((p) => p.k === key);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setK((j) => {
        if (j + 1 >= msgs.length) {
          setPlaying(false);
          return j;
        }
        return j + 1;
      });
    }, 1700);
    return () => window.clearInterval(id);
  }, [playing, msgs.length]);

  const cw = W / Math.max(1, parts.length);
  const x = (c: number): number => cw * c + cw / 2;
  const y = (j: number): number => 52 + j * 40 + 18;
  const H = 52 + msgs.length * 40 + 10;
  const maxc = Math.max(7, Math.floor(cw / 7.6));
  const m = k >= 0 ? msgs[k] : undefined;
  const caption =
    m === undefined
      ? S.reader.seqIdle
      : S.reader.seqLine(
          parts[col(m.a)]?.n ?? m.a,
          parts[col(m.b)]?.n ?? m.b,
          m.text.replace(/^\d+\.\s*/, ""),
        );
  return (
    <figure className="fig2 seq">
      <div ref={ref}>
        {W > 50 && (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={S.reader.seqAria}>
            {parts.map((p, c) => (
              <g key={p.k}>
                {wrapText(p.n, maxc)
                  .slice(0, 2)
                  .map((ln, j) => (
                    <text key={j} className="pt" x={x(c)} y={14 + j * 15} textAnchor="middle">
                      {ln}
                    </text>
                  ))}
                <line className="life" x1={x(c)} x2={x(c)} y1={40} y2={H} />
              </g>
            ))}
            {msgs.map((msg, j) => {
              const x1 = x(col(msg.a));
              const x2 = x(col(msg.b));
              const dn = Math.sign(x2 - x1) || 1;
              const yy = y(j);
              const cls = `msg${msg.ret ? " ret" : ""}${j === k ? " on" : k >= 0 && j < k ? " past" : ""}`;
              return (
                <g
                  key={j}
                  className={cls}
                  onClick={() => {
                    setPlaying(false);
                    setK(j);
                  }}
                >
                  <rect x={0} y={yy - 26} width={W} height={40} fill="transparent" />
                  <path d={`M${x1} ${yy} H${x2 - dn * 2}`} />
                  <path d={`M${x2 - dn * 9} ${yy - 6} L${x2} ${yy} L${x2 - dn * 9} ${yy + 6}`} />
                  <text x={Math.min(x1, x2) + 6} y={yy - 8}>
                    {msg.text}
                  </text>
                </g>
              );
            })}
            {m !== undefined && (
              <motion.circle
                key={k}
                r={7}
                fill="var(--acc)"
                stroke="var(--bg2)"
                strokeWidth={3}
                cy={y(k)}
                initial={{ cx: reduced ? x(col(m.b)) : x(col(m.a)) }}
                animate={{ cx: x(col(m.b)) }}
                transition={{ duration: reduced ? 0 : 0.8, ease: [0.45, 0, 0.2, 1] }}
              />
            )}
          </svg>
        )}
      </div>
      <figcaption aria-live="polite">{caption}</figcaption>
      <div className="fignav">
        <button
          className="btn sm pri"
          type="button"
          onClick={() => {
            if (playing) setPlaying(false);
            else {
              setK(0);
              setPlaying(true);
            }
          }}
        >
          {playing ? <IPause /> : k >= 0 ? <IRestart /> : <IPlay />}
          {playing ? S.reader.seqPause : k >= 0 ? S.reader.seqReplay : S.reader.seqPlay}
        </button>
      </div>
    </figure>
  );
}

/** The lesson's "one machine" flowchart: user, app process and database inside one machine. */
function FlowDiagram({ block }: { block: Extract<Block, { t: "flow" }> }): ReactElement {
  const reduced = useReducedMotion();
  const { user: u, app: a, db: d, machine: mc } = block;
  return (
    <figure className="fig2">
      <svg
        className="ill"
        viewBox="0 0 520 160"
        role="img"
        aria-label={S.reader.flowAria(u, a, d, mc)}
      >
        <rect
          x="150"
          y="10"
          width="360"
          height="140"
          rx="10"
          fill="none"
          stroke="var(--line2)"
          strokeWidth="1.5"
          strokeDasharray="7 6"
        />
        <text className="b" x="166" y="34">
          {mc}
        </text>
        <line x1="52" y1="92" x2="376" y2="92" stroke="var(--line2)" strokeWidth="2" />
        <circle cx="40" cy="92" r="12" fill="var(--bg3)" stroke="var(--dim)" strokeWidth="2" />
        <text className="b" x="40" y="132" textAnchor="middle">
          {u}
        </text>
        <rect x="190" y="66" width="128" height="52" rx="8" className="bx" />
        <text className="b" x="254" y="97" textAnchor="middle">
          {a}
        </text>
        <path d="M376 72v40c0 6 16 9 46 9s46-3 46-9V72" className="bx" />
        <ellipse cx="422" cy="72" rx="46" ry="9" className="bx" />
        <text className="b" x="422" y="104" textAnchor="middle">
          {d}
        </text>
        {!reduced && (
          <circle r="6" fill="var(--acc)" stroke="var(--bg2)" strokeWidth="3">
            <animateMotion
              dur="3.2s"
              repeatCount="indefinite"
              path="M40 92H376"
              keyPoints="0;0;1;1"
              keyTimes="0;.15;.75;1"
              calcMode="spline"
              keySplines="0 0 1 1;.6 0 .4 1;0 0 1 1"
            />
          </circle>
        )}
      </svg>
    </figure>
  );
}
