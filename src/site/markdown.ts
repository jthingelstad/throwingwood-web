// The reading pages written in Markdown (content/*.md): each file is its front matter
// (key: value lines between --- fences) and a body in the small part of Markdown the
// site uses: ## and ### headings (each with an id from its words), paragraphs, - and 1.
// lists, | tables (a header row of empty cells means no header), definition lists (a
// term, then lines that start with ": "), an image alone on its line, **bold** and
// [links](href), and a gameplay clip, an "image" whose file is an MP4 under
// /landing/video/ (clip()). Nothing else is read as Markdown, and raw HTML is escaped, never passed
// through. The words live in content/ so they outlive the build (the web-structure
// review, 2026-12-04, Option A); this file is the whole renderer, with no dependency.
//
// A file with `path` is a page (MARKDOWN_PAGES); one with `fragment` is a piece another
// page includes (fragment()). In the words, {{play}} is where the game starts: the game's
// host where it is live (config.gameBase), else the home page's ways to start.
import fs from "node:fs";
import { esc, page } from "./layout.ts";
import { clip, webpSize } from "./media.ts";
import { signup } from "./newsletter.ts";
import { PLAY_ORIGIN, SITE_TITLE } from "./site.ts";

const CONTENT = new URL("../../content/", import.meta.url);
const PUBLIC = new URL("../../public/", import.meta.url);

export function parse(text: string) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error("no front matter");
  const meta: Record<string, any> = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z]+):\s*(.*)$/);
    if (!kv) throw new Error(`front matter line: ${line}`);
    meta[kv[1]] = kv[2];
  }
  return { meta, body: text.slice(m[0].length) };
}

export const slug = (words: string) =>
  words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// A link leaving the site opens with rel="noopener" (validate:site), except Jamie's
// own sites and the game's host, which are this site's.
const linkTag = (href: string, text: string) => {
  const external =
    /^https?:/.test(href) &&
    !href.startsWith(`${PLAY_ORIGIN}/`) &&
    !href.includes("thingelstad");
  return `<a href="${href}"${external ? ' rel="noopener"' : ""}>${text}</a>`;
};

// Inline: escape first, then bold and links (their href escaped with the rest).
export function inline(text: string) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => linkTag(href, t));
}

function image(alt: string, src: string) {
  const { width, height } = webpSize(
    fs.readFileSync(new URL(src.slice(1), PUBLIC)),
  );
  // a tall capture (a phone's) keeps the landing pages' phone width
  const cls = height > width ? "shot shot--tall" : "shot";
  return `<p><img class="${cls}" src="${esc(src)}" width="${width}" height="${height}" alt="${esc(alt)}" loading="lazy" decoding="async"></p>`;
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c: string) => c.trim());

function table(lines: string[]) {
  const head = cells(lines[0]);
  const rows = lines.slice(2).map(cells);
  const thead = head.every((c: string) => !c)
    ? ""
    : `<thead><tr>${head.map((c: string) => `<th scope="col">${inline(c)}</th>`).join("")}</tr></thead>`;
  const tbody = rows
    .map(
      (r: string[]) =>
        `<tr><th scope="row">${inline(r[0])}</th>${r
          .slice(1)
          .map((c: string) => `<td>${inline(c)}</td>`)
          .join("")}</tr>`,
    )
    .join("\n");
  return `<table class="controls">${thead}<tbody>\n${tbody}\n</tbody></table>`;
}

function list(lines: string[], ordered: boolean) {
  const tag = ordered ? "ol" : "ul";
  const items = lines.map(
    (l: string) =>
      `<li>${inline(l.replace(ordered ? /^\d+\.\s+/ : /^-\s+/, ""))}</li>`,
  );
  return `<${tag}>\n${items.join("\n")}\n</${tag}>`;
}

// A definition list: blocks of a term line and ": " lines, one after another.
function definitions(block: string[]) {
  const out: any[] = [];
  for (const line of block) {
    if (line.startsWith(": ")) out.push(`<dd>${inline(line.slice(2))}</dd>`);
    else out.push(`<dt>${inline(line)}</dt>`);
  }
  return `<dl>\n${out.join("\n")}\n</dl>`;
}

export function render(body: string, words: any = {}) {
  const text = body.replace(/\{\{(\w+)\}\}/g, (_: string, key: string) => {
    if (!(key in words)) throw new Error(`no value for {{${key}}}`);
    return words[key];
  });
  // blocks are separated by blank lines; a definition list's terms are joined into one
  const blocks = text
    .trim()
    .split(/\n\s*\n/)
    .map((b: string) => b.split("\n"));
  const merged: any[] = [];
  for (const b of blocks) {
    const isDef =
      b.length >= 2 && b.slice(1).every((l: string) => l.startsWith(": "));
    const last = merged.at(-1);
    if (isDef && last?.def) last.lines.push(...b);
    else merged.push({ lines: b, def: isDef });
  }
  return merged
    .map(({ lines, def }: { lines?: any; def?: any }) => {
      const first = lines[0];
      if (def) return definitions(lines);
      const h = first.match(/^(#{2,3})\s+(.+)$/);
      if (h && lines.length === 1) {
        const level = h[1].length;
        return `<h${level} id="${slug(h[2])}"${level === 2 ? ' class="display"' : ""}>${inline(h[2])}</h${level}>`;
      }
      const im = first.match(/^!\[([^\]]+)\]\((\/[^)\s]+\.webp)\)$/);
      if (im && lines.length === 1) return image(im[1], im[2]);
      const mv = first.match(
        /^!\[([^\]]+)\]\((\/landing\/video\/[a-z0-9-]+\.mp4)\)$/,
      );
      if (mv && lines.length === 1) return clip(mv[1], mv[2]);
      if (lines.every((l: string) => l.startsWith("|"))) return table(lines);
      if (lines.every((l: string) => /^-\s/.test(l))) return list(lines, false);
      if (lines.every((l: string) => /^\d+\.\s/.test(l)))
        return list(lines, true);
      if (lines.some((l: string) => /^(#|-\s|\d+\.\s|\||!\[)/.test(l)))
        throw new Error(`a block this renderer does not read: ${first}`);
      return `<p>${inline(lines.join(" "))}</p>`;
    })
    .join("\n");
}

// A page with `credits: <language>` opens with that credits file's own first line.
const read = (file: string) => {
  const { meta, body } = parse(fs.readFileSync(new URL(file, CONTENT), "utf8"));
  if (meta.credits) meta.lede = credits(meta.credits).meta.lede;
  return { meta, body };
};
export const CONTENT_FILES = fs
  .readdirSync(CONTENT)
  .filter((f) => f.endsWith(".md"))
  .sort();

// Keep the same marks on /rules/ and in llms.txt for the throw in this build.
export const throwSequence = (stage4: boolean | undefined) =>
  stage4
    ? "THROW, tap at the white stripes for POWER and tap at the gold mark for RELEASE."
    : "THROW, tap in the stripes for POWER and tap on the solid mark for RELEASE.";

// About's credits, in every language (content/credits/). /about/ prints the English ones; the
// apps' About draws contract/about.json, made here by tools/contract.mjs, so one edit
// reaches every client. Each block is a kind and its parts, a part with an href a link.
const CREDITS = "credits/";
function credits(language: string) {
  return read(`${CREDITS}${language}.md`);
}

export type CreditPart = { text: string; href?: string };
export type CreditBlock = {
  kind: "lede" | "heading" | "text" | "item";
  parts: CreditPart[];
};

const parts = (text: string): CreditPart[] =>
  text
    .split(/(\[[^\]]+\]\([^)\s]+\))/)
    .filter(Boolean)
    .map((piece) => {
      const link = piece.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      return link ? { text: link[1], href: link[2] } : { text: piece };
    });

export function creditBlocks(language: string): CreditBlock[] {
  const { meta, body } = credits(language);
  return [
    { kind: "lede", parts: parts(meta.lede) },
    ...body
      .trim()
      .split(/\n+/)
      .map((line): CreditBlock => {
        if (line.startsWith("## "))
          return { kind: "heading", parts: parts(line.slice(3)) };
        if (line.startsWith("- "))
          return { kind: "item", parts: parts(line.slice(2)) };
        return { kind: "text", parts: parts(line) };
      }),
  ];
}

// The words a page's {{...}} take, from the build's config.
export const wordsFor = (config: any = {}) => ({
  play: config.gameBase ? `${config.gameBase}/` : "/#play",
  throwSequence: throwSequence(config.stage4),
  get credits() {
    return credits("en").body.trim();
  },
  get throwSteps() {
    return read(config.stage4 ? "throw-hand.md" : "throw-meter.md").body.trim();
  },
});

export function fragment(name: string, config: any = {}) {
  const file = CONTENT_FILES.find((f) => read(f).meta.fragment === name);
  if (!file) throw new Error(`no fragment ${name}`);
  return render(read(file).body, wordsFor(config));
}

function markdownPage(file: string) {
  const { meta, body } = read(file);
  for (const key of ["path", "tab", "title", "description", "lede"])
    if (!meta[key]) throw new Error(`content/${file}: no ${key}`);
  return {
    path: meta.path,
    file: `${meta.path.slice(1)}index.html`,
    sources: [
      `content/${file}`,
      ...(body.includes("{{throwSteps}}")
        ? ["content/throw-hand.md", "content/throw-meter.md"]
        : []),
      ...(body.includes("{{credits}}") ? [`content/${CREDITS}en.md`] : []),
    ],
    // the words are read again at each build, so `npm run dev` shows an edit at once
    render: ({
      tinylytics,
      config = {},
    }: {
      tinylytics?: any;
      config?: any;
    }) => {
      const { meta, body } = read(file);
      return page({
        path: meta.path,
        title: `${meta.tab} · ${SITE_TITLE}`,
        description: meta.description,
        body: `<section class="frame intro">
  <h1 class="display">${inline(meta.title)}</h1>
  <p class="lede">${inline(meta.lede)}</p>
</section>
<section class="frame prose article">
${render(body, wordsFor(config))}
</section>
${signup()}`,
        tinylytics,
        release: config.release?.text,
      });
    },
  };
}

export const MARKDOWN_PAGES = CONTENT_FILES.filter(
  (f) => read(f).meta.path,
).map(markdownPage);
