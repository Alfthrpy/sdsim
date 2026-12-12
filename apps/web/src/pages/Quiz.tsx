import { animate, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { conceptNumber, concepts, type Concept, type Question } from "../content.ts";
import { num1 } from "../i18n.ts";
import { answered, isDone, nextStepOf, stepHref } from "../progress.ts";
import { href } from "../router.ts";
import { updateConcept, type Progress } from "../store.ts";
import { S } from "../strings.ts";
import { ConceptHead } from "../ui/ConceptHead.tsx";
import { IArrow, ICheck, ICross } from "../ui/icons.tsx";
import { useReducedMotion } from "../ui/useMedia.ts";

type Answer = number | number[] | Record<number, number> | null;

const SET = 5;
const letter = (i: number): string => String.fromCharCode(65 + i);

/** Questions in sessions of about five, easier first. A last session of fewer than three joins the one before. */
function sessionsOf(c: Concept): Question[][] {
  const all = c.questions
    .map((q, k) => ({ q, k, d: (q as { difficulty?: number }).difficulty ?? 1 }))
    .sort((a, b) => a.d - b.d || a.k - b.k)
    .map((x) => x.q);
  const sets: Question[][] = [];
  for (let i = 0; i < all.length; i += SET) sets.push(all.slice(i, i + SET));
  const lastSet = sets[sets.length - 1];
  if (sets.length > 1 && lastSet !== undefined && lastSet.length < 3) {
    sets.pop();
    sets[sets.length - 1]?.push(...lastSet);
  }
  return sets;
}

/** A stable shuffle per question, so the right column of a matching question does not mirror the left. */
function shuffled<T>(arr: T[], key: string): Array<[T, number]> {
  let s = 2166136261;
  for (const ch of key) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  const a = arr.map((x, i): [T, number] => [x, i]);
  for (let i = a.length - 1; i > 0; i--) {
    s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0;
    const j = s % (i + 1);
    const t = a[i] as [T, number];
    a[i] = a[j] as [T, number];
    a[j] = t;
  }
  return a;
}

/** A stable shuffle in which no item stays beside its own pair, so no answer can be read straight across. */
function deranged<T>(arr: T[], key: string): Array<[T, number]> {
  for (let attempt = 0; attempt < 24; attempt++) {
    const a = shuffled(arr, attempt === 0 ? key : `${key}#${attempt}`);
    if (a.every(([, i], k) => i !== k)) return a;
  }
  // A shift by one always moves every item.
  return arr.map((_, k): [T, number] => {
    const i = (k + 1) % arr.length;
    return [arr[i] as T, i];
  });
}

/** A number as people type it in Indonesian: comma for decimals, dots for thousands. */
export function parseNum(raw: string): number | null {
  let s = raw.replace(/\s/g, "");
  if (s === "") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

const same = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export function isRight(q: Question, a: Answer): boolean {
  if (a === null) return false;
  switch (q.type) {
    case "mcq":
      return a === q.answer;
    case "multi":
      return Array.isArray(a) && same([...a].sort(), [...q.answer].sort());
    case "order":
      return Array.isArray(a) && same(a, q.answer);
    case "match":
      return typeof a === "object" && !Array.isArray(a) && q.pairs.every((_, i) => a[i] === i);
    case "estimate":
      return typeof a === "number" && a >= q.answer.min && a <= q.answer.max;
  }
}

const complete = (q: Question, a: Answer): boolean => {
  if (a === null) return false;
  if (q.type === "multi") return Array.isArray(a) && a.length > 0;
  if (q.type === "order") return Array.isArray(a) && a.length === q.options.length;
  if (q.type === "match") return Object.keys(a).length === q.pairs.length;
  return true;
};

export function Quiz({
  concept,
  progress,
}: {
  concept: Concept;
  progress: Progress;
}): ReactElement {
  const p = progress.concepts[concept.id];
  const sets = useMemo(() => sessionsOf(concept), [concept]);
  const [si, setSi] = useState(() => {
    const k = sets.findIndex((s) => s.some((q) => p?.qa?.includes(q.id) !== true));
    return k < 0 ? 0 : k;
  });
  const set = sets[si] ?? [];
  const [qi, setQi] = useState(0);
  const [res, setRes] = useState<boolean[]>([]);
  const [ans, setAns] = useState<Answer>(null);
  const [checked, setChecked] = useState(false);
  const [finished, setFinished] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const q = set[qi];
  const num = conceptNumber(concept.id);

  useEffect(() => {
    if (!checked) return;
    // Enter in an answer field checks it; focus moves on so the next Enter goes to the next question.
    nextRef.current?.focus({ preventScroll: true });
    feedbackRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [checked, reduced]);

  const check = (): void => {
    if (q === undefined || !complete(q, ans)) return;
    const ok = isRight(q, ans);
    setRes((r) => [...r, ok]);
    setChecked(true);
    updateConcept(concept.id, (x) => ({
      ...x,
      qa: x.qa?.includes(q.id) === true ? x.qa : [...(x.qa ?? []), q.id],
      qr: [...(x.qr ?? []).filter((id) => id !== q.id), ...(ok ? [q.id] : [])],
    }));
  };
  const advance = (): void => {
    if (qi === set.length - 1) setFinished(true);
    else {
      setQi(qi + 1);
      setAns(null);
      setChecked(false);
    }
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };
  const startSet = (k: number): void => {
    setSi(k);
    setQi(0);
    setRes([]);
    setAns(null);
    setChecked(false);
    setFinished(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="quiz">
      <ConceptHead
        concept={concept}
        p={p}
        here="quiz"
        kicker={<span className="k">{S.quiz.kicker(num)}</span>}
      />
      <div className="qtop">
        <span className="k">
          {finished
            ? S.quiz.sessionDoneLabel
            : q !== undefined
              ? S.quiz.question(qi + 1, set.length)
              : ""}
        </span>
        {sets.length > 1 && (
          <span className="dim" style={{ fontSize: 13 }}>
            {S.quiz.session(si + 1, sets.length)}
          </span>
        )}
      </div>
      <div className="qbar" aria-hidden="true">
        {set.map((x, k) => (
          <i
            key={x.id}
            className={
              k < res.length ? (res[k] === true ? "ok" : "no") : k === qi && !finished ? "cur" : ""
            }
          />
        ))}
      </div>

      {finished ? (
        <div key="score" className="rise">
          <Score
            concept={concept}
            set={set}
            res={res}
            progress={progress}
            onAgain={() => {
              // The next session that still has unanswered questions, else simply the next one.
              const open = sets.findIndex(
                (x, k) => k !== si && x.some((qq) => p?.qa?.includes(qq.id) !== true),
              );
              startSet(open >= 0 ? open : (si + 1) % sets.length);
            }}
            again={sets.length > 1 ? S.quiz.nextSession : S.quiz.again}
          />
        </div>
      ) : q !== undefined ? (
        // CSS entrances keyed on the question: the next question shows at once.
        <div key={`${si}:${qi}`} className="qin">
          <p className="qprompt">{q.prompt}</p>
          {S.quiz.hint[q.type] !== undefined && <p className="qhint">{S.quiz.hint[q.type]}</p>}
          <QuestionUI q={q} ans={ans} setAns={setAns} checked={checked} onEnter={check} />
          {checked && (
            <div
              className={`feedback rise ${res[res.length - 1] === true ? "ok" : "no"}`}
              role="status"
            >
              <Feedback q={q} ans={ans} ok={res[res.length - 1] === true} />
            </div>
          )}
          <div className="qactions" ref={feedbackRef}>
            {checked ? (
              <button className="btn pri" type="button" onClick={advance} ref={nextRef}>
                {qi === set.length - 1 ? S.quiz.result : S.quiz.next}
                <IArrow />
              </button>
            ) : (
              <button
                className="btn pri"
                type="button"
                onClick={check}
                disabled={!complete(q, ans)}
              >
                {S.quiz.check}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Mark({ ok }: { ok: boolean }): ReactElement {
  return (
    <span
      style={{
        color: ok ? "var(--ok)" : "var(--bad)",
        display: "inline-flex",
        alignItems: "center",
        height: "1.45em",
      }}
    >
      {ok ? <ICheck /> : <ICross />}
    </span>
  );
}

function Feedback({ q, ans, ok }: { q: Question; ans: Answer; ok: boolean }): ReactElement {
  return (
    <>
      <h3>
        <Mark ok={ok} />
        {ok ? S.quiz.right : S.quiz.wrong}
      </h3>
      <p style={{ fontSize: 15 }}>{q.explanation}</p>
      {q.type === "order" && !ok && (
        <>
          <p style={{ marginTop: 12, fontWeight: 600 }}>{S.quiz.rightOrder}</p>
          <ol style={{ margin: "6px 0 0", paddingLeft: 22 }}>
            {q.answer.map((i) => (
              <li key={i}>{q.options[i]}</li>
            ))}
          </ol>
        </>
      )}
      {q.type === "match" && !ok && (
        <>
          <p style={{ marginTop: 12, fontWeight: 600 }}>{S.quiz.rightPairs}</p>
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
            {q.pairs.map(([l, r]) => (
              <li key={l}>
                <b>{l}</b>: {r}
              </li>
            ))}
          </ul>
        </>
      )}
      {q.type === "estimate" && typeof ans === "number" && (
        <p className="dim" style={{ marginTop: 10, fontSize: 14 }}>
          {S.quiz.accepted(num1(q.answer.min), num1(q.answer.max), q.unit, num1(ans))}
        </p>
      )}
    </>
  );
}

interface UIProps {
  q: Question;
  ans: Answer;
  setAns: (a: Answer) => void;
  checked: boolean;
  onEnter: () => void;
}

function QuestionUI(props: UIProps): ReactElement {
  const { q } = props;
  if (q.type === "mcq" || q.type === "multi") return <Choice {...props} q={q} />;
  if (q.type === "order") return <Order {...props} q={q} />;
  if (q.type === "match") return <Match {...props} q={q} />;
  return <Estimate {...props} q={q} />;
}

function Choice({
  q,
  ans,
  setAns,
  checked,
}: UIProps & { q: Extract<Question, { type: "mcq" | "multi" }> }): ReactElement {
  const picked = (i: number): boolean =>
    q.type === "mcq" ? ans === i : Array.isArray(ans) && ans.includes(i);
  const rightSet = q.type === "mcq" ? [q.answer] : q.answer;
  return (
    <div className="opts" role={q.type === "mcq" ? "radiogroup" : "group"}>
      {q.options.map((o, i) => {
        const cls = checked
          ? rightSet.includes(i)
            ? "opt right"
            : picked(i)
              ? "opt wrong"
              : "opt"
          : "opt";
        return (
          <motion.button
            key={i}
            type="button"
            className={cls}
            role={q.type === "mcq" ? "radio" : "checkbox"}
            aria-checked={picked(i)}
            disabled={checked}
            whileTap={checked ? undefined : { scale: 0.985 }}
            onClick={() => {
              if (q.type === "mcq") setAns(i);
              else {
                const cur = Array.isArray(ans) ? ans : [];
                setAns(cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]);
              }
            }}
          >
            <span className="key">{letter(i)}</span>
            <span>{o}</span>
            <span className="mark">
              {checked && (rightSet.includes(i) || picked(i)) ? (
                <Mark ok={rightSet.includes(i)} />
              ) : null}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

function Order({
  q,
  ans,
  setAns,
  checked,
}: UIProps & { q: Extract<Question, { type: "order" }> }): ReactElement {
  const cur = Array.isArray(ans) ? ans : [];
  // Plain buttons with a CSS entrance: a picked step is on screen at once, even when taps come fast.
  return (
    <div>
      <div className="opts" style={{ minHeight: 52 }}>
        {cur.length === 0 && <p className="order-empty">{S.quiz.orderEmpty}</p>}
        {cur.map((i, k) => {
          const good = checked ? q.answer[k] === i : undefined;
          return (
            <button
              key={i}
              type="button"
              className={
                good === undefined ? "opt fresh" : good ? "opt fresh right" : "opt fresh wrong"
              }
              aria-pressed="true"
              disabled={checked}
              onClick={() => setAns(cur.filter((x) => x !== i))}
            >
              <span className="key">{k + 1}</span>
              <span>{q.options[i]}</span>
              <span className="mark">{good !== undefined && <Mark ok={good} />}</span>
            </button>
          );
        })}
      </div>
      {cur.length < q.options.length && (
        <div className="opts" style={{ marginTop: 16 }}>
          {q.options.map((o, i) =>
            cur.includes(i) ? null : (
              <button
                key={i}
                type="button"
                className="opt pool"
                onClick={() => setAns([...cur, i])}
              >
                <span className="key">+</span>
                <span>{o}</span>
                <span />
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

function Match({
  q,
  ans,
  setAns,
  checked,
}: UIProps & { q: Extract<Question, { type: "match" }> }): ReactElement {
  const pairs = (
    ans !== null && typeof ans === "object" && !Array.isArray(ans) ? ans : {}
  ) as Record<number, number>;
  const [sel, setSel] = useState<number | null>(null);
  const right = useMemo(
    () =>
      deranged(
        q.pairs.map((x) => x[1]),
        q.id,
      ),
    [q],
  );
  const order = Object.keys(pairs).map(Number);
  const no = (l: number): number => order.indexOf(l) + 1;
  const pickLeft = (i: number): void => {
    if (pairs[i] !== undefined) {
      const next = { ...pairs };
      delete next[i];
      setAns(next);
      setSel(i);
    } else setSel(sel === i ? null : i);
  };
  const pickRight = (r: number): void => {
    if (sel === null) return;
    const next: Record<number, number> = {};
    for (const [l, v] of Object.entries(pairs)) if (v !== r) next[Number(l)] = v;
    next[sel] = r;
    setAns(next);
    setSel(null);
  };
  return (
    <div className="match">
      <div className="col">
        {q.pairs.map(([l], i) => (
          <button
            key={i}
            type="button"
            className={
              checked
                ? pairs[i] === i
                  ? "opt right"
                  : "opt wrong"
                : pairs[i] !== undefined
                  ? "opt paired"
                  : "opt"
            }
            aria-pressed={sel === i}
            disabled={checked}
            onClick={() => pickLeft(i)}
          >
            <span>
              {l}
              {checked && pairs[i] !== i && (
                <small className="fix">{S.quiz.rightPair(q.pairs[i]?.[1] ?? "")}</small>
              )}
            </span>
            <span>{pairs[i] !== undefined && <span className="chip">{no(i)}</span>}</span>
          </button>
        ))}
      </div>
      <div className="col">
        {right.map(([text, r]) => {
          const l = order.find((k) => pairs[k] === r);
          return (
            <button
              key={r}
              type="button"
              className={
                checked
                  ? l === r
                    ? "opt right"
                    : "opt wrong"
                  : l !== undefined
                    ? "opt paired"
                    : "opt"
              }
              disabled={checked || (sel === null && l === undefined)}
              aria-label={l !== undefined ? `${text}, ${S.quiz.picked(no(l))}` : text}
              onClick={() => pickRight(r)}
              style={sel !== null && !checked ? { borderColor: "var(--faint)" } : undefined}
            >
              <span>{text}</span>
              <span>{l !== undefined && <span className="chip">{no(l)}</span>}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Estimate({
  q,
  setAns,
  checked,
  onEnter,
}: UIProps & { q: Extract<Question, { type: "estimate" }> }): ReactElement {
  const [text, setText] = useState("");
  return (
    <div className="est">
      <label className="sr" htmlFor={`est-${q.id}`}>
        {S.quiz.yourAnswer}
      </label>
      <input
        id={`est-${q.id}`}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        disabled={checked}
        autoFocus
        onChange={(e) => {
          setText(e.target.value);
          setAns(parseNum(e.target.value));
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          // No keypress follows, so the Enter cannot also press the button that takes focus next.
          e.preventDefault();
          onEnter();
        }}
      />
      <span className="est-unit">{q.unit}</span>
    </div>
  );
}

function Score(props: {
  concept: Concept;
  set: Question[];
  res: boolean[];
  progress: Progress;
  onAgain: () => void;
  again: string;
}): ReactElement {
  const { concept, set, res, progress } = props;
  const n = res.filter(Boolean).length;
  const countRef = useRef<HTMLSpanElement>(null);
  const still = useReducedMotion();
  useEffect(() => {
    const el = countRef.current;
    if (el === null) return;
    if (still) {
      el.textContent = String(n);
      return;
    }
    const c = animate(0, n, {
      duration: 0.25 * n,
      ease: "easeOut",
      onUpdate: (v) => (el.textContent = String(Math.round(v))),
    });
    return () => c.stop();
  }, [n, still]);
  const idx = concepts.findIndex((c) => c.id === concept.id);
  const nextConcept = concepts[idx + 1];
  const p = progress.concepts[concept.id];
  const quizLeft = answered(concept, p) < concept.questions.length;
  return (
    <div className="panel score">
      <p className="big">
        <span ref={countRef}>0</span>
        <small className="dim" style={{ fontSize: 28 }}>
          /{set.length}
        </small>
      </p>
      <h2>
        {n === set.length
          ? S.quiz.allRight
          : n >= set.length - 1
            ? S.quiz.almost
            : S.quiz.sessionDone}
      </h2>
      <p className="dim">{n === set.length ? S.quiz.allRightBody : S.quiz.reviewBody}</p>
      <div className="review">
        <ol>
          {set.map((q, k) => (
            <li key={q.id}>
              <Mark ok={res[k] === true} />
              <span>{q.prompt.length > 130 ? `${q.prompt.slice(0, 127)}…` : q.prompt}</span>
            </li>
          ))}
        </ol>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {!quizLeft && !isDone(concept, p, "read") ? (
          <a className="btn pri" href={stepHref(concept, "read", p)}>
            {S.quiz.toRead}
            <IArrow />
          </a>
        ) : concept.lab !== null && !quizLeft ? (
          <a className="btn pri" href={href({ name: "lab", id: concept.id })}>
            {S.quiz.toLab}
            <IArrow />
          </a>
        ) : quizLeft ? (
          <button className="btn pri" type="button" onClick={props.onAgain}>
            {props.again}
            <IArrow />
          </button>
        ) : nextConcept !== undefined ? (
          <a
            className="btn pri"
            href={stepHref(
              nextConcept,
              nextStepOf(nextConcept, progress.concepts[nextConcept.id]) ?? "read",
            )}
          >
            {S.quiz.toNext(conceptNumber(nextConcept.id))}
            <IArrow />
          </a>
        ) : (
          <a className="btn pri" href="#/progres">
            {S.quiz.progress}
          </a>
        )}
        {!quizLeft && (
          <button className="btn" type="button" onClick={props.onAgain}>
            {props.again}
          </button>
        )}
      </div>
    </div>
  );
}
