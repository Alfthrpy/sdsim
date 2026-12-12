import { useSyncExternalStore } from "react";

/** Hash routes, so any static host serves every page from index.html. */
export type Route =
  | { name: "home" }
  | { name: "read"; id: string; section?: number }
  | { name: "quiz"; id: string }
  | { name: "lab"; id: string }
  | { name: "progress" }
  | { name: "missing" };

export function parse(hash: string): Route {
  const path = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (path.length === 0) return { name: "home" };
  const [head, id, rest] = path;
  if (head === "progres" && id === undefined) return { name: "progress" };
  if (head === "konsep" && id !== undefined) {
    if (rest === undefined) return { name: "read", id };
    if (rest === "latihan") return { name: "quiz", id };
    if (rest === "lab") return { name: "lab", id };
    if (/^\d+$/.test(rest)) return { name: "read", id, section: Number(rest) - 1 };
  }
  return { name: "missing" };
}

export const href = (r: Route): string => {
  switch (r.name) {
    case "home":
      return "#/";
    case "progress":
      return "#/progres";
    case "read":
      return r.section === undefined ? `#/konsep/${r.id}` : `#/konsep/${r.id}/${r.section + 1}`;
    case "quiz":
      return `#/konsep/${r.id}/latihan`;
    case "lab":
      return `#/konsep/${r.id}/lab`;
    default:
      return "#/";
  }
};

const subscribe = (l: () => void): (() => void) => {
  window.addEventListener("hashchange", l);
  return () => window.removeEventListener("hashchange", l);
};

export const useHash = (): string =>
  useSyncExternalStore(
    subscribe,
    () => location.hash,
    () => "",
  );

export const go = (r: Route, replace = false): void => {
  if (replace) history.replaceState(null, "", href(r));
  else location.hash = href(r);
  if (replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
};
