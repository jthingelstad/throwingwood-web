// The game modes' badge coins (src/badges/mode-badges.json), drawn as Kubb's are
// (tools/render-art.mjs: the engine's own pieces and camera, the game's renderer, nothing
// drawn by hand) but in each mode's own scene, by the mode's own code, with a rim that says
// the mode. What to draw is data, tools/art/mode-art.json. They have a folder and a
// manifest of their own, so public/art/manifest.json and Kubb's coins stay as they were.
//
//   npm run art:modes              draw every coin at every size into public/art/modes/
//   npm run art:modes -- --check   (in `npm run check`) as render-art's --check
//   node tools/render-mode-art.mjs --sheet <folder>
//       pictures to look at and send: badges-all.png, and badges-<group>.png for one mode
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { format } from "prettier";
import { makeBallpark } from "../src/modes/baseball/ballpark.ts";
import { PARK } from "../src/modes/baseball/paint.ts";
import { makeForge } from "../src/modes/power/forge.ts";
import { PowerFx } from "../src/modes/power/fx.ts";
import { makeSpeedway } from "../src/modes/speed/speedway.ts";
import { Stage } from "../src/render/scenes.ts";
import { setSpriteMaker } from "../src/render/glow.ts";
import { pictureOf, readPictures } from "./art-pictures.mjs";
import {
  ART_DIR,
  SIZES,
  drawPicture,
  openEngine,
  recorder,
  sha256,
} from "./render-art.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
export const MODE_ART_DIR = path.join(ART_DIR, "modes");
const MANIFEST = path.join(MODE_ART_DIR, "manifest.json");
const LEVELS = ["beginner", "club", "pro"];
const TAU = Math.PI * 2;

// Each group's place. Every maker is the mode's own; a still picture has no match behind
// it, and nothing in it moves.
const PLACES = {
  // on the infield's dirt: this near, the park's own grass would be Kubb's
  baseball: () => ({
    ...makeBallpark({ reduced: true }),
    groundOf: () => ({
      ...PARK.ground,
      pitch: PARK.dirt,
      stripe: PARK.dirt,
      rough: PARK.dirt,
    }),
    beyond: () => {},
  }),
  power: (fx) => makeForge({ reduced: true, fx }),
  kingrace: () => makeSpeedway({ reduced: true }),
  many: () => makeSpeedway({ reduced: true }),
};
// across the modes: Kubb's Park and the three modes' places, a quarter each
const QUARTERS = [null, "baseball", "power", "kingrace"];

const fxOf = (spec) => {
  const fx = new PowerFx({ reduced: true, clock: () => 10 });
  if (spec?.kind === "blast") fx.add("blast", spec);
  if (spec?.kind === "blast") fx.moments[0].born = 10 - spec.age;
  if (spec?.kind === "shield")
    fx.effects = [{ move: "shield", kubb: spec.kubb, x: spec.x, y: spec.y }];
  return fx;
};

// Every coin: { id, badge, group, level, shot, fx, ring, rim }
export function modePictures(
  data = read("tools/art/mode-art.json"),
  list = read("src/badges/mode-badges.json"),
  made = new Map(),
) {
  const have = Object.keys(data.badges).sort().join();
  if (
    have !==
    list.badges
      .map((b) => b.id)
      .sort()
      .join()
  )
    throw new Error(
      "art: tools/art/mode-art.json's badges must be src/badges/mode-badges.json's",
    );
  return list.badges.flatMap((b) =>
    LEVELS.map((level) => {
      const spec = data.badges[b.id];
      return {
        id: `${b.id}-${level}`,
        badge: b.id,
        group: b.group,
        level,
        shot: spec[level] ?? spec.shot,
        fx: spec.fx ?? null,
        picture: pictureOf(made, b.id, level),
        shifts: data.shifts,
        ring: data.rings[level],
        rim: data.rims[b.group],
      };
    }),
  );
}

// The rim just inside the level's ring, in the 400-px frame's units: `r` its middle, `w`
// its width.
function drawRim(ctx, k, { kind, paint }) {
  const r = 169,
    w = 22,
    c = 200 * k;
  ctx.save();
  ctx.translate(c, c);
  ctx.scale(k, k);
  const band = (color, from = 0, to = TAU, width = w) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, from, to);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  const parts = (n, colors, turn = -Math.PI / 2) => {
    for (let i = 0; i < n; i++)
      band(
        colors[i % colors.length],
        turn + (i / n) * TAU,
        turn + ((i + 1) / n) * TAU,
      );
  };
  if (kind === "chequers") parts(28, paint);
  else if (kind === "lanes") parts(paint.length, paint);
  else if (kind === "quarters") parts(4, paint, -Math.PI);
  else band(paint[0]);
  if (kind === "stitches") {
    ctx.lineCap = "round";
    ctx.strokeStyle = paint[1];
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU;
      const at = (q, t) => [Math.cos(a + t) * q, Math.sin(a + t) * q];
      ctx.moveTo(...at(r + 8, -0.055));
      ctx.lineTo(...at(r, 0.055));
      ctx.lineTo(...at(r - 8, -0.055));
    }
    ctx.stroke();
  }
  if (kind === "rivets") {
    ctx.fillStyle = paint[1];
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const x = Math.cos(a) * r,
        y = Math.sin(a) * r;
      ctx.moveTo(x + 7.5, y);
      ctx.arc(x, y, 7.5, 0, TAU);
    }
    ctx.fill();
  }
  ctx.strokeStyle = "#16130f";
  ctx.lineWidth = 4;
  for (const at of [r - w / 2, r + w / 2]) {
    ctx.beginPath();
    ctx.arc(0, 0, at, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

// One coin on ctx at S px.
export async function drawModePicture(ctx, S, pic, E, cache) {
  const draw = async (place) => {
    const stage = new Stage({ reduced: true });
    if (place) stage.useLook(PLACES[place](fxOf(pic.fx)));
    // (drawPicture finds the stage and the ground made here: a mode's place plays the
    // Park's grass, flat)
    const key = "day";
    const [dx, dy] = pic.shifts[place] ?? [0, 0];
    const pieces = pic.shot.pieces.map((p) => ({
      ...p,
      x: p.x + dx,
      y: p.y + dy,
    }));
    await drawPicture(
      ctx,
      S,
      { scene: key, shot: { ...pic.shot, pieces }, ring: pic.ring },
      E,
      cache,
      new Map([[key, stage]]),
    );
  };
  if (pic.picture) await drawPicture(ctx, S, pic, E, cache, new Map());
  else if (pic.group !== "across") await draw(pic.group);
  else
    for (const [i, place] of QUARTERS.entries()) {
      const a = -Math.PI + (i * TAU) / 4;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(S / 2, S / 2);
      ctx.arc(S / 2, S / 2, S, a, a + TAU / 4);
      ctx.closePath();
      ctx.clip();
      await draw(place);
      ctx.restore();
    }
  drawRim(ctx, S / 400, pic.rim);
}

const sprites = () => setSpriteMaker((w, h) => createCanvas(w, h));

async function hashOf(pic, E, cache) {
  const rec = recorder();
  setSpriteMaker(rec.canvas);
  try {
    await drawModePicture(rec.ctx, 512, pic, E, cache);
  } finally {
    sprites();
  }
  return sha256(rec.log.join("\n"));
}

const allPictures = async () =>
  modePictures(undefined, undefined, await readPictures());

export const modeFile = (pic, size) => `${pic.id}-${size}.png`;

export async function renderModes() {
  const E = await openEngine();
  const cache = new Map();
  sprites();
  const manifest = { engine: E.version, sizes: SIZES, badges: [] };
  fs.rmSync(MODE_ART_DIR, { recursive: true, force: true });
  fs.mkdirSync(MODE_ART_DIR, { recursive: true });
  for (const pic of await allPictures()) {
    const files = {};
    for (const S of SIZES) {
      const cv = createCanvas(S, S);
      await drawModePicture(cv.getContext("2d"), S, pic, E, cache);
      const png = cv.toBuffer("image/png");
      fs.writeFileSync(path.join(MODE_ART_DIR, modeFile(pic, S)), png);
      files[S] = sha256(png);
    }
    manifest.badges.push({
      id: pic.id,
      drawing: await hashOf(pic, E, cache),
      files,
    });
  }
  fs.writeFileSync(
    MANIFEST,
    await format(JSON.stringify(manifest), { parser: "json" }),
  );
  return manifest;
}

// What is wrong with the committed coins, [] when nothing.
export async function checkModeArt() {
  if (!fs.existsSync(MANIFEST)) return ["public/art/modes/ is missing"];
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  const E = await openEngine();
  const cache = new Map();
  const problems = [];
  const left = new Map(manifest.badges.map((b) => [b.id, b]));
  const files = new Set(["manifest.json"]);
  for (const pic of await allPictures()) {
    const had = left.get(pic.id);
    left.delete(pic.id);
    if (!had) {
      problems.push(`${pic.id}: not in the manifest`);
      continue;
    }
    if ((await hashOf(pic, E, cache)) !== had.drawing)
      problems.push(
        `${pic.id}: a fresh drawing differs from the committed one`,
      );
    for (const S of SIZES) {
      const f = modeFile(pic, S);
      files.add(f);
      const abs = path.join(MODE_ART_DIR, f);
      if (!fs.existsSync(abs)) problems.push(`${f}: missing`);
      else if (sha256(fs.readFileSync(abs)) !== had.files[S])
        problems.push(`${f}: differs from its manifest hash`);
    }
  }
  for (const id of left.keys()) problems.push(`${id}: not a badge now`);
  for (const f of fs.readdirSync(MODE_ART_DIR))
    if (!files.has(f)) problems.push(`${f}: not in the manifest`);
  return problems;
}

// ---------- sheets ----------

const words = (ctx, text, wide) => {
  const out = [""];
  for (const w of text.split(" ")) {
    const next = out.at(-1) ? `${out.at(-1)} ${w}` : w;
    if (ctx.measureText(next).width > wide && out.at(-1)) out.push(w);
    else out[out.length - 1] = next;
  }
  return out;
};

// What a level needs, as the sheet says it.
export function levelNeeds(b, n) {
  if (b.count.how === "best") return `${n} or fewer`;
  if (b.count.how === "modes") return n === 4 ? "all 4 modes" : `${n} modes`;
  if (b.count.how === "different") return `${n} moves`;
  if (b.count.how === "sum") return n === 1 ? "once" : `${n} in all`;
  return n === 1 ? "1 game" : `${n} games`;
}

// One picture: every badge of `groups`, its three coins, name, words and levels.
export async function sheet(file, groups, { title, note }) {
  const list = read("src/badges/mode-badges.json");
  const E = await openEngine();
  const cache = new Map();
  sprites();
  const pics = new Map((await allPictures()).map((p) => [p.id, p]));
  const S = 150,
    gap = 16,
    pad = 48,
    row = 222,
    cols = 2,
    colW = 3 * S + 2 * gap + 300 + 56;
  const shown = list.groups.filter((g) => groups.includes(g.id));
  const of = (g) => list.badges.filter((b) => b.group === g.id);
  const head = shown.length > 1 ? 84 : 0;
  const H =
    160 +
    shown.reduce((h, g) => h + head + Math.ceil(of(g).length / cols) * row, 0) +
    30;
  const W = 2 * pad + cols * colW - 56;
  const cv = createCanvas(W, H);
  const ctx = cv.getContext("2d");
  const INK = "#16130f";
  const text = (s, x, y, font, color = INK, align = "left") => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
  };
  ctx.fillStyle = "#fbf6ea";
  ctx.fillRect(0, 0, W, H);
  text(title, pad, 78, "bold 44px Helvetica");
  text(note, pad, 116, "22px Helvetica", "#6b6256");
  let y = 160;
  for (const g of shown) {
    if (shown.length > 1) {
      ctx.fillStyle = INK;
      ctx.fillRect(pad, y, W - 2 * pad, 3);
      text(g.name, pad, y + 44, "bold 30px Helvetica");
      y += head;
    }
    const badges = of(g);
    for (const [i, b] of badges.entries()) {
      const x = pad + (i % cols) * colW;
      const top = y + Math.floor(i / cols) * row;
      for (const [j, level] of LEVELS.entries()) {
        const c = createCanvas(S * 2, S * 2);
        await drawModePicture(
          c.getContext("2d"),
          S * 2,
          pics.get(`${b.id}-${level}`),
          E,
          cache,
        );
        const cx = x + j * (S + gap);
        ctx.drawImage(c, cx, top, S, S);
        text(
          levelNeeds(b, b.levels[level]),
          cx + S / 2,
          top + S + 28,
          "bold 19px Helvetica",
          INK,
          "center",
        );
      }
      const tx = x + 3 * (S + gap) + 8;
      text(b.name, tx, top + 40, "bold 27px Helvetica");
      ctx.font = "21px Helvetica";
      words(ctx, b.words, 285).forEach((line, n) =>
        text(line, tx, top + 72 + n * 27, "21px Helvetica", "#4a4338"),
      );
    }
    y += Math.ceil(badges.length / cols) * row;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, cv.toBuffer("image/png"));
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const args = process.argv.slice(2);
  if (args.includes("--check")) {
    const problems = await checkModeArt();
    if (problems.length) {
      console.error(
        `art: ${problems.length} problem(s); run npm run art:modes and commit public/art/modes/\n  ${problems.slice(0, 40).join("\n  ")}`,
      );
      process.exit(1);
    }
    console.log(
      "art: every mode coin matches its manifest and a fresh drawing",
    );
  } else if (args.includes("--sheet")) {
    const dir = args[args.indexOf("--sheet") + 1];
    const { groups } = read("src/badges/mode-badges.json");
    const note =
      "Beginner, Club and Pro, left to right. Every count is a first guess.";
    await sheet(
      path.join(dir, "badges-all.png"),
      groups.map((g) => g.id),
      { title: "Badges for the game modes", note },
    );
    for (const g of groups)
      await sheet(path.join(dir, `badges-${g.id}.png`), [g.id], {
        title: `${g.name}: the badges`,
        note,
      });
    console.log(`Wrote the sheets to ${dir}`);
  } else {
    const m = await renderModes();
    console.log(`Wrote ${m.badges.length} coins to public/art/modes/`);
  }
  process.exit(0);
}
