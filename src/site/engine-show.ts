// The Kubb Engine on show, on the home page and on /engine/: one throw drawn from the
// engine's own numbers, the math inside it, and what it did when it played itself.
//
// src/site/figures/ holds what the engine gave: throw.svg (the baton every twentieth of a
// second), hit-<ms>.svg (the same throw after the hit) and selfplay.json (the count of
// games, throws and steps of physics). How they are made: docs/AGENT-REFERENCE.md
// "The engine's numbers". Nothing here is drawn or counted by hand.
import fs from "node:fs";
import { esc } from "./layout.ts";

const FIGURES = new URL("./figures/", import.meta.url);
const read = (file: string) =>
  fs.readFileSync(new URL(file, FIGURES), "utf8").trim();

export const SELF_PLAY = JSON.parse(read("selfplay.json"));
const games = Object.values<number>(SELF_PLAY.games).reduce((a, b) => a + b, 0);
// "1.7 million", "755 million": never rounded up past what was counted
export const inMillions = (n: number) => {
  const m = n / 1e6;
  return `${m < 10 ? Math.floor(m * 10) / 10 : Math.floor(m)} million`;
};

// A throw to play with in 3D (Jamie, 2026-12-31: "showing a baton hitting Kubbs and
// falling down and such"; public/js/throw3d.js): real throws from the engine, recorded
// by the build (tools/throws.mjs). Hidden until the script finds it can draw. Without a
// build's file there is no stage.
export function throwStage(config: any = {}) {
  const { throws, pieces } = config;
  if (!throws?.url || !pieces?.url) return "";
  const chips = (pick: string, list: any[], on: string) =>
    list
      .map(
        ({ id, name }) =>
          `<button type="button" class="chip" data-pick="${pick}" data-id="${esc(id)}" aria-pressed="${id === on}">${esc(name)}</button>`,
      )
      .join("");
  return `<div class="stage" data-throws="${esc(throws.url)}" data-wood="${esc(pieces.url)}" hidden>
  <div class="stage__view">
    <canvas class="stage__canvas" tabindex="0" aria-label="A baton thrown at the kubbs chosen below, in 3D. Drag or use the arrow keys to look from another side."></canvas>
    <p class="stage__status" data-throw-status>Loading the throw…</p>
  </div>
  <div class="stage__play">
    <button type="button" class="button" data-throw-again>Throw again</button>
    <button type="button" class="chip" data-throw-slow aria-pressed="true">Slow motion</button>
    <input class="stage__time" type="range" min="0" max="1000" value="0" data-throw-time aria-label="Move through the throw">
  </div>
  <div class="chips stage__chips" role="group" aria-label="What to throw at"><span class="label">Throw at</span>${chips("setup", throws.setups, throws.setups[0].id)}</div>
  <div class="chips stage__chips" role="group" aria-label="How to throw"><span class="label">How</span>${chips("way", throws.ways, "normal")}</div>
  <p class="stage__line" data-throw-line aria-live="polite"></p>
  <p class="stage__note">These are real throws from the engine. Drag to look from another side.</p>
</div>`;
}

const HITS = [0, 50, 100, 150, 300, 858];
const later = (ms: number) =>
  ms === 0 ? "The hit" : `${(ms / 1000).toFixed(2)} s later`;

export function throwFigure() {
  return `<figure class="one-throw">
  ${read("throw.svg")}
  <ol class="hits">
    ${HITS.map((ms) => `<li>${read(`hit-${String(ms).padStart(3, "0")}.svg`)}<span>${later(ms)}</span></li>`).join("\n    ")}
  </ol>
  <figcaption>This is one throw from the engine. The baton leaves the hand at 10 meters a second and hits the first kubb 0.9 seconds later. That kubb knocks down the one behind it. The baton is drawn every twentieth of a second, and the marks on the ground are one meter apart.</figcaption>
</figure>`;
}

const LAWS = [
  [
    "Spin",
    "I·ω̇ + ω × (I·ω) = τ",
    "A baton can turn end over end, roll and wobble at the same time. The engine works out all of it in 3D.",
  ],
  [
    "Air",
    "a = −k |v − w| (v − w)",
    "Air slows a baton down, and a faster baton slows down more. Wind and gusts push it off line. The Mars pitch has Mars gravity and no air drag.",
  ],
  [
    "Wood on wood",
    "|F| ≤ μN",
    "Kubbs and batons have slightly rounded edges, as real ones do. For every hit, the engine works out how much the wood bounces and how much it slides.",
  ],
  [
    "Ground",
    "v′ = −e v",
    "Grass, sand and snow each bounce and slide differently. A grass pitch also has harder and softer spots.",
  ],
  [
    "Time",
    "Δt = 1/240 s",
    "The engine updates every piece 240 times a second, and up to 1,920 times a second when pieces are about to hit.",
  ],
];

export function laws() {
  return `<div class="laws">
  <h2 class="display big" id="math">The math inside a throw</h2>
  <ul class="laws__list">
    ${LAWS.map(([name, formula, words]) => `<li><h3>${name}</h3><p>${esc(words)}</p><code>${esc(formula)}</code></li>`).join("\n    ")}
  </ul>
</div>`;
}

export function selfPlay() {
  const version = SELF_PLAY.engine.split(".").slice(0, 2).join(".");
  return `<div class="self-play">
  <div class="self-play__text">
    <h2 class="display big" id="self-play">The engine has played itself ${games.toLocaleString("en-US")} times</h2>
    <p>Bots played all of these games on version ${version}, with the same physics you get when you play.</p>
  </div>
  <ul class="self-play__totals">
    <li><strong>${inMillions(SELF_PLAY.throws)}</strong> throws</li>
    <li><strong>${inMillions(SELF_PLAY.steps)}</strong> steps of physics</li>
  </ul>
</div>`;
}
