// Hash routes: `#` or nothing is the lab list, `#<lab-slug>` is a lab. A plain `#name` (no slashes) works on
// GitHub Pages and inside embedded previews alike.
import { useEffect, useState } from "react";
import { t } from "./i18n.ts";
import { findLab } from "./labs.ts";
import { Home } from "./ui/Home.tsx";
import { LabPage } from "./ui/LabPage.tsx";

const route = (): string => decodeURIComponent(location.hash.replace(/^#\/?/, ""));

export function App() {
  const [path, setPath] = useState(route);
  useEffect(() => {
    const onChange = (): void => {
      setPath(route());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  if (path === "") return <Home />;
  const lab = findLab(path);
  if (lab === undefined)
    return (
      <main className="home">
        <p className="error">{t("ui.error.lab-not-found")}</p>
        <a href="#">{t("ui.nav.home")}</a>
      </main>
    );
  return <LabPage key={lab.slug} lab={lab} />;
}
