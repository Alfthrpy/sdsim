import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { conceptById, conceptNumber, concepts, contentCommit, type Concept } from "./content.ts";
import { Home } from "./pages/Home.tsx";
import { ProgressPage } from "./pages/Progress.tsx";
import { Quiz } from "./pages/Quiz.tsx";
import { Reader } from "./pages/Reader.tsx";
import { isDone, nextStepOf, stepHref, stepsOf, unitNext } from "./progress.ts";
import { href, parse, useHash, type Route } from "./router.ts";
import { canStore, setLast, useProgress, type Progress } from "./store.ts";
import { S } from "./strings.ts";
import { IMenu, ICross } from "./ui/icons.tsx";
import { Pips } from "./ui/Pips.tsx";

const Lab = lazy(() => import("./pages/Lab.tsx").then((m) => ({ default: m.Lab })));

const pageKey = (r: Route): string => ("id" in r ? `${r.name}:${r.id}` : r.name);

export function App(): ReactElement {
  const hash = useHash();
  const route = parse(hash);
  const progress = useProgress();
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = useCallback((): void => setDrawer(false), []);
  const mainRef = useRef<HTMLElement>(null);
  const concept = "id" in route ? conceptById(route.id) : undefined;
  const key = pageKey(route);

  useEffect(() => {
    if (route.name === "read" || route.name === "quiz" || route.name === "lab")
      setLast(href(route));
    setDrawer(false);
  }, [hash]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [key]);

  let page: ReactNode;
  if (route.name === "home") page = <Home progress={progress} />;
  else if (route.name === "progress") page = <ProgressPage progress={progress} />;
  else if (concept === undefined || route.name === "missing") page = <Missing />;
  else if (route.name === "read")
    page = <Reader concept={concept} section={route.section} progress={progress} />;
  else if (route.name === "quiz") page = <Quiz concept={concept} progress={progress} />;
  else if (route.name === "lab" && concept.lab !== null)
    page = (
      <Suspense fallback={null}>
        <Lab concept={concept} lab={concept.lab} progress={progress} />
      </Suspense>
    );
  else page = <Missing />;

  return (
    <MotionConfig reducedMotion="user">
      <a
        className="skip"
        href="#isi"
        onClick={(e) => (e.preventDefault(), mainRef.current?.focus())}
      >
        {S.skip}
      </a>
      <TopBar route={route} concept={concept} onMenu={() => setDrawer(true)} />
      <div className="layout">
        <Side route={route} concept={concept} progress={progress} />
        <main className="main" id="isi" ref={mainRef} tabIndex={-1} style={{ outline: "none" }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={key}
              className="wrap"
              initial={{ opacity: 0, y: 10 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: 0.32, ease: [0.2, 0.7, 0.2, 1] },
              }}
              exit={{ opacity: 0, y: -6, transition: { duration: 0.14 } }}
            >
              {page}
            </motion.div>
          </AnimatePresence>
          <footer className="faint" style={{ fontSize: 12, marginTop: 64 }}>
            {S.footer(contentCommit)}
          </footer>
        </main>
      </div>
      <AnimatePresence>
        {drawer && <Drawer route={route} progress={progress} onClose={closeDrawer} />}
      </AnimatePresence>
    </MotionConfig>
  );
}

function crumbOf(route: Route, concept: Concept | undefined): ReactNode {
  const unit = (
    <a href="#/">
      {S.unit} · {S.unitTitle}
    </a>
  );
  if (route.name === "progress") return S.progress.title;
  if (concept === undefined) return unit;
  const n = conceptNumber(concept.id);
  const step =
    route.name === "read" ? S.steps.read : route.name === "quiz" ? S.steps.quiz : S.steps.lab;
  return (
    <>
      <span className="crumb-unit">
        <a href="#/">{S.unit}</a> ·{" "}
      </span>
      {n} · {step}
    </>
  );
}

function TopBar({
  route,
  concept,
  onMenu,
}: {
  route: Route;
  concept: Concept | undefined;
  onMenu: () => void;
}) {
  const ok = canStore();
  return (
    <header className="top">
      <a className="logo" href="#/">
        <i aria-hidden="true">
          <b />
          <b />
          <b />
        </i>
        {S.brand}
      </a>
      <span className="crumb">{crumbOf(route, concept)}</span>
      <span className="spacer" />
      <nav className="links" aria-label={S.brand}>
        <a href="#/" aria-current={route.name === "home" ? "page" : undefined}>
          {S.nav.home}
        </a>
        <a href="#/progres" aria-current={route.name === "progress" ? "page" : undefined}>
          {S.nav.progress}
        </a>
      </nav>
      <span className={ok ? "save" : "save off"} title={ok ? S.saved : S.notSaved}>
        <i aria-hidden="true" />
        <span className="long">{ok ? S.saved : S.notSaved}</span>
        <span className="sr">{ok ? S.saved : S.notSaved}</span>
      </span>
      <button className="btn sm menu-btn" type="button" onClick={onMenu} aria-haspopup="dialog">
        <IMenu />
        {S.nav.menu}
      </button>
    </header>
  );
}

function ConceptLinks({ route, progress }: { route: Route; progress: Progress }) {
  const next = unitNext(progress);
  return (
    <>
      {concepts.map((c) => {
        const p = progress.concepts[c.id];
        const here = "id" in route && route.id === c.id;
        const step = nextStepOf(c, p);
        return (
          <a
            key={c.id}
            href={step === null ? href({ name: "read", id: c.id }) : stepHref(c, step, p)}
            aria-current={here ? "page" : undefined}
          >
            {here && <motion.span layoutId="side-mark" className="bar-mark" />}
            <span className={step === null ? "n d" : "n"}>{conceptNumber(c.id)}</span>
            <span>{S.short[c.id] ?? c.title}</span>
            <Pips concept={c} p={p} next={next?.concept.id === c.id ? next.step : null} />
          </a>
        );
      })}
    </>
  );
}

function Side({
  route,
  concept,
  progress,
}: {
  route: Route;
  concept: Concept | undefined;
  progress: Progress;
}) {
  if (
    concept === undefined ||
    route.name === "home" ||
    route.name === "progress" ||
    route.name === "missing"
  ) {
    return (
      <nav className="side" aria-label={S.conceptsCount(concepts.length)}>
        <div className="h k">{S.conceptsCount(concepts.length)}</div>
        <ConceptLinks route={route} progress={progress} />
      </nav>
    );
  }
  const n = conceptNumber(concept.id);
  const p = progress.concepts[concept.id];
  const sec = route.name === "read" ? (route.section ?? 0) : -1;
  return (
    <nav className="side" aria-label={concept.title}>
      {route.name === "read" && (
        <>
          <div className="h k">{S.reader.toc(n)}</div>
          {concept.sections.map((s, i) => (
            <a
              key={s.title}
              href={href({ name: "read", id: concept.id, section: i })}
              aria-current={i === sec ? "true" : undefined}
            >
              {i === sec && <motion.span layoutId="toc-mark" className="bar-mark" />}
              <span className={(p?.sec ?? -1) >= i || p?.read === true ? "n d" : "n"}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span>{s.title}</span>
              <span />
            </a>
          ))}
        </>
      )}
      <div className={route.name === "read" ? "h k sep" : "h k"}>{S.stepsNav}</div>
      {stepsOf(concept).map((s) => {
        const here = route.name === s;
        return (
          <a key={s} href={stepHref(concept, s, p)} aria-current={here ? "page" : undefined}>
            {here && <motion.span layoutId="step-mark" className="bar-mark" />}
            <span className={isDone(concept, p, s) ? "n d" : "n"}>
              {isDone(concept, p, s) ? "✓" : "·"}
            </span>
            <span>{S.steps[s]}</span>
            <span className="faint mono" style={{ fontSize: 12 }}>
              {s === "quiz"
                ? S.stepCount.quiz(concept.questions.length)
                : s === "read"
                  ? S.stepCount.read(concept.sections.length)
                  : ""}
            </span>
          </a>
        );
      })}
      <div className="h k sep">{S.nav.all}</div>
      <ConceptLinks route={route} progress={progress} />
    </nav>
  );
}

function Drawer({
  route,
  progress,
  onClose,
}: {
  route: Route;
  progress: Progress;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      // Keep Tab inside the open drawer.
      if (e.key !== "Tab" || ref.current === null) return;
      const items = ref.current.querySelectorAll<HTMLElement>("a[href], button");
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      if (opener?.isConnected === true) opener.focus({ preventScroll: true });
    };
  }, [onClose]);
  const next = unitNext(progress);
  return (
    <>
      <motion.div
        className="drawer-back"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        ref={ref}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={S.nav.menu}
        initial={{ x: "100%" }}
        animate={{ x: 0, transition: { type: "spring", stiffness: 420, damping: 40 } }}
        exit={{ x: "100%", transition: { duration: 0.18 } }}
      >
        <div className="dh">
          <span className="k">{S.conceptsCount(concepts.length)}</span>
          <button className="icon-btn" type="button" onClick={onClose} aria-label={S.nav.closeMenu}>
            <ICross />
          </button>
        </div>
        <a href="#/" aria-current={route.name === "home" ? "page" : undefined}>
          <span className="n mono faint">·</span>
          <span>{S.nav.home}</span>
          <span />
        </a>
        <a href="#/progres" aria-current={route.name === "progress" ? "page" : undefined}>
          <span className="n mono faint">·</span>
          <span>{S.nav.progress}</span>
          <span />
        </a>
        {concepts.map((c) => {
          const p = progress.concepts[c.id];
          const step = nextStepOf(c, p);
          return (
            <a
              key={c.id}
              href={step === null ? href({ name: "read", id: c.id }) : stepHref(c, step, p)}
              aria-current={"id" in route && route.id === c.id ? "page" : undefined}
            >
              <span className="mono faint" style={{ fontSize: 13 }}>
                {conceptNumber(c.id)}
              </span>
              <span style={{ lineHeight: 1.35 }}>{c.title}</span>
              <Pips concept={c} p={p} next={next?.concept.id === c.id ? next.step : null} />
            </a>
          );
        })}
      </motion.div>
    </>
  );
}

function Missing() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
      <h1>{S.missing.title}</h1>
      <p className="dim">{S.missing.body}</p>
      <a className="btn pri" href="#/">
        {S.missing.home}
      </a>
    </div>
  );
}
