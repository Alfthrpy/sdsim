/**
 * Content bundle for the Unit 0 web app: reads a pinned sdlab checkout (curriculum, lessons, questions, lab
 * spec, source registry) and the contract's Indonesian strings, and writes plain JSON the app imports.
 *
 *   node scripts/bundle.ts <path to sdlab>
 *
 * Writes src/content/unit0.json, src/content/i18n.json and content.lock (the sdlab commit). The app never
 * reads sdlab at build time, so a deploy needs only this repository.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const sdlab = resolve(process.argv[2] ?? process.env["SDLAB_DIR"] ?? join(app, "../../../sdlab"));

type Yaml = Record<string, unknown>;
const readYaml = (path: string): Yaml => parse(readFileSync(path, "utf8")) as Yaml;

const commit = execFileSync("git", ["-C", sdlab, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const dirty = execFileSync(
  "git",
  ["-C", sdlab, "status", "--porcelain", "content", "curriculum", "references"],
  {
    encoding: "utf8",
  },
).trim();
if (dirty !== "")
  throw new Error(`sdlab has uncommitted content changes; commit them first:\n${dirty}`);

interface Source {
  id: string;
  title: string;
  publisher?: string;
  url?: string;
}
const registry = new Map<string, Source>();
for (const s of (readYaml(join(sdlab, "references/registry.yaml"))["sources"] as Yaml[]) ?? []) {
  registry.set(s["id"] as string, {
    id: s["id"] as string,
    title: s["title"] as string,
    publisher: (s["publisher"] as string | undefined) ?? undefined,
    url: (s["url"] as string | null | undefined) ?? undefined,
  });
}

// ---------------------------------------------------------------------------------------------------------
// Markdown: the small subset the lessons use (paragraphs, ## headings, lists, code, mermaid, inline marks).
// ---------------------------------------------------------------------------------------------------------

const esc = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function inline(text: string, notes: string[]): string {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(?<![\w*])\*([^*\n]+)\*(?!\w)/g, "<em>$1</em>");
  s = s.replace(
    /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );
  return s.replace(/\[\^([\w.-]+)\]/g, (_m, id: string) => {
    if (!registry.has(id)) throw new Error(`unknown source ${id}`);
    if (!notes.includes(id)) notes.push(id);
    return `<sup class="fn"><button type="button" data-s="${id}" aria-label="Sumber ${notes.indexOf(id) + 1}">${notes.indexOf(id) + 1}</button></sup>`;
  });
}

type Block =
  | { t: "html"; html: string }
  | {
      t: "seq";
      parts: Array<{ k: string; n: string }>;
      msgs: Array<{ a: string; b: string; ret: boolean; text: string }>;
    }
  | { t: "flow"; user: string; app: string; db: string; machine: string };

interface Section {
  title: string;
  blocks: Block[];
}

function diagram(src: string): Block {
  if (/sequenceDiagram/.test(src)) {
    const parts = [...src.matchAll(/participant (\w+) as (.+)/g)].map((m) => ({
      k: m[1] as string,
      n: (m[2] as string).trim(),
    }));
    const msgs = [...src.matchAll(/(\w+)\s*(-->>|->>)\s*(\w+):\s*(.+)/g)].map((m) => ({
      a: m[1] as string,
      ret: m[2] === "-->>",
      b: m[3] as string,
      text: (m[4] as string).trim(),
    }));
    return { t: "seq", parts, msgs };
  }
  const label = (k: string): string =>
    src.match(new RegExp(`${k}\\[\\(?([^\\])]+)`))?.[1]?.trim() ?? k;
  return { t: "flow", user: label("P"), app: label("A"), db: label("D"), machine: label("M") };
}

function lesson(text: string): {
  sections: Section[];
  notes: string[];
  attribution: string | null;
} {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
  const [main, ...rest] = body.split("\n---\n");
  const attribution = rest.length > 0 ? rest.join("\n").trim() : null;
  const notes: string[] = [];
  const sections: Section[] = [{ title: "Pengantar", blocks: [] }];
  let html: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const current = (): Section => sections[sections.length - 1] as Section;
  const flushText = (): void => {
    if (para.length > 0) html.push(`<p>${inline(para.join(" "), notes)}</p>`);
    para = [];
    if (list !== null) {
      const items = list.items.map((x) => `<li>${inline(x, notes)}</li>`).join("");
      html.push(`<${list.tag}>${items}</${list.tag}>`);
      list = null;
    }
  };
  const flushHtml = (): void => {
    flushText();
    if (html.length > 0) current().blocks.push({ t: "html", html: html.join("") });
    html = [];
  };
  const lines = (main ?? "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i] as string;
    let m: RegExpMatchArray | null;
    if (ln.startsWith("```")) {
      const kind = ln.slice(3).trim();
      const code: string[] = [];
      while (!(lines[++i] as string).startsWith("```")) code.push(lines[i] as string);
      if (kind === "mermaid") {
        flushHtml();
        current().blocks.push(diagram(code.join("\n")));
      } else {
        flushText();
        html.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
      }
    } else if ((m = ln.match(/^## (.*)/))) {
      flushHtml();
      sections.push({ title: inline(m[1] as string, notes), blocks: [] });
    } else if ((m = ln.match(/^(#{3,4}) (.*)/))) {
      flushText();
      html.push(`<h3>${inline(m[2] as string, notes)}</h3>`);
    } else if ((m = ln.match(/^\s*(\d+)\. (.*)/)) || (m = ln.match(/^\s*[-*] (.*)/))) {
      const tag = /^\s*\d+\. /.test(ln) ? "ol" : "ul";
      const item = (m[m.length - 1] as string).trim();
      if (para.length > 0 || (list !== null && list.tag !== tag)) flushText();
      if (list === null) list = { tag, items: [] };
      list.items.push(item);
    } else if (ln.trim() === "") {
      flushText();
    } else if (list !== null && /^\s{2,}\S/.test(ln)) {
      list.items[list.items.length - 1] += ` ${ln.trim()}`;
    } else {
      if (list !== null) flushText();
      para.push(ln.trim());
    }
  }
  flushHtml();
  return { sections: sections.filter((s) => s.blocks.length > 0), notes, attribution };
}

// ---------------------------------------------------------------------------------------------------------

const curriculum = readYaml(join(sdlab, "curriculum/concepts.yaml"))["concepts"] as Yaml[];
const unit0 = curriculum.filter((c) => c["unit"] === 0);

const QUESTION_FIELDS = [
  "id",
  "type",
  "difficulty",
  "prompt",
  "options",
  "answer",
  "pairs",
  "unit",
  "explanation",
];
const LAB_FIELDS = [
  "id",
  "title",
  "goal",
  "mode",
  "difficulty",
  "duration_min",
  "illustrative",
  "illustrative_note",
  "topology",
  "traffic",
  "allowed_edits",
  "targets",
  "structural_rules",
  "hints",
  "reference_solution",
  "wrong_answers",
  "debrief",
];
const pick = (o: Yaml, keys: string[]): Yaml =>
  Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

const concepts = unit0.map((c) => {
  const id = c["id"] as string;
  const dir = join(sdlab, "content/concepts", id);
  const { sections, notes, attribution } = lesson(readFileSync(join(dir, "lesson.md"), "utf8"));
  const questions = ((readYaml(join(dir, "questions.yaml"))["questions"] as Yaml[]) ?? []).map(
    (q) => pick(q, QUESTION_FIELDS),
  );
  let lab: Yaml | null = null;
  try {
    lab = pick(readYaml(join(dir, "lab.yaml")), LAB_FIELDS);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return {
    id,
    title: c["title"] as string,
    prerequisites: (c["prerequisites"] as string[]) ?? [],
    objectives: (c["objectives"] as string[]) ?? [],
    sections,
    sources: notes.map((n) => registry.get(n) as Source),
    attribution,
    questions,
    lab,
  };
});

const out = join(app, "src/content");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "unit0.json"), `${JSON.stringify({ commit, concepts }, null, 1)}\n`);
const strings = parse(readFileSync(join(app, "../../contract/i18n/id.yaml"), "utf8")) as Record<
  string,
  string
>;
writeFileSync(join(out, "i18n.json"), `${JSON.stringify(strings, null, 1)}\n`);
writeFileSync(
  join(app, "content.lock"),
  `# The sdlab commit apps/web/src/content was built from (scripts/bundle.ts).\nsdlab ${commit}\n`,
);
console.log(
  `${concepts.length} concepts, ${concepts.reduce((n, c) => n + c.questions.length, 0)} questions, ` +
    `${concepts.filter((c) => c.lab !== null).length} lab(s) from sdlab ${commit.slice(0, 7)}`,
);
