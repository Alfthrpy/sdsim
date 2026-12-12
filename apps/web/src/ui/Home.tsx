import { t } from "../i18n.ts";
import { LABS } from "../labs.ts";

export function Home() {
  return (
    <main className="home">
      <header className="brand">
        <p className="mark">SD Lab</p>
        <h1>{t("ui.nav.labs")}</h1>
      </header>
      <ul className="lab-list">
        {LABS.map((lab) => (
          <li key={lab.slug}>
            <a href={`#${lab.slug}`}>
              <strong>{lab.spec.title}</strong>
              <span>{lab.spec.goal}</span>
              <small>
                {t("ui.step.case")} · {t("ui.step.play")} · {t("ui.step.tune")} ·{" "}
                {t("ui.step.check")}
              </small>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
