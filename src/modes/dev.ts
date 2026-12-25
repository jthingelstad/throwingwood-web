// /modes-dev/?mode=<id>&step=<n>: a mode's module on its fixture views, on this machine
// only (the deploy build has no such page). The pitch, the camera and the throw are the
// real game's on the Kubb engine the page carries; the mode's view is laid over the
// engine's need, so a mode can be built before its engine is. docs/MODES.md "The
// development page".
import { Engine } from "../engine/index.ts";
import { Game } from "../game/game.ts";
import { h } from "../ui/dom.ts";
import { loadMode, modeIds } from "./index.ts";
import { language } from "../game/language.ts";

const config = JSON.parse(document.getElementById("kubb-config")!.textContent!);
const params = new URLSearchParams(location.search);
const ui = document.getElementById("ui")!;
const id = params.get("mode") ?? modeIds()[0];
const mod = await loadMode(id);
const { default: fixtures } = await mod.fixtures();

const engine = await Engine.create({
  sources: config.luaUrl,
  wasmUrl: config.wasmUrl,
});
await document.fonts?.load('900 40px "Londrina Solid"').catch(() => null);

// (the step asked for from the first view: a mode of two games picks its HUD by it)
let at =
  Math.max(0, Number(params.get("step") ?? 1) - 1) % fixtures.steps.length;
let view = fixtures.steps[at].view;
let asks: any = null; // what the step says over the engine's need, until it is answered
const over = (need: Record<string, any>) => {
  if (!need) return need;
  const { file, ...rest } = need;
  return { ...rest, ...asks, variant: view };
};
const real = {
  view: engine.view.bind(engine),
  need: engine.need.bind(engine),
  apply: engine.apply.bind(engine),
};
engine.view = () => {
  const v = real.view();
  return { ...v, need: over(v.need) };
};
engine.need = () => over(real.need());
engine.apply = (action, done) => {
  if (action.type !== "variant") return real.apply(action, done);
  console.log("variant action", action);
  const next = fixtures.act?.(action, view) ?? { ok: false, why: "no act" };
  if (next.ok === false) return next;
  view = next;
  asks = null;
  return { ok: true };
};

// in the browser's language, so a new one is read here too (docs/LANGUAGES.md)
language.deviceChanged(navigator.languages);

const game = new Game({ engine, canvas: document.getElementById("pitch"), ui });
game.onError = (err: any) => console.error(err);
const start = () => {
  game.newMatch({
    seed: 7,
    cpu: "B",
    first: "A",
    opening: "6",
    teams: {
      A: { name: "Mighty Maple", players: [{ name: "Mighty Maple" }] },
      B: { name: "Computer", players: [{ name: "Computer" }] },
    },
  });
  game.localSide = "A";
};
game.useMode(mod, {
  actions: {
    again: () => go(0),
    home: () => console.log("home"),
    games: () => console.log("games"),
  },
});
start();
ui.querySelector("[data-test=loading]")?.remove();

const name = h("b");
function go(n: number) {
  at = (n + fixtures.steps.length) % fixtures.steps.length;
  view = fixtures.steps[at].view;
  asks = fixtures.steps[at].need ?? null;
  name.textContent = `${at + 1}. ${fixtures.steps[at].label}`;
  // the view as an action's result, so its events play
  game.modeHost.seen = "";
  game.enter(engine.view());
}
const step = (label: string, fn: Record<string, any>) =>
  h("button", { type: "button", onclick: fn }, label);
ui.append(
  h(
    "div",
    {
      "data-test": "modes-dev",
      style: {
        position: "absolute",
        left: "50%",
        bottom: "90px",
        transform: "translateX(-50%)",
        zIndex: 99,
        display: "flex",
        gap: "8px",
        background: "#fff",
        padding: "4px 8px",
        opacity: 0.85,
      },
    },
    step("<", () => go(at - 1)),
    name,
    step(">", () => go(at + 1)),
    step("play again", () => go(at)),
    step("rules", () => game.modeHost.showHow()),
  ),
);
go(at);
game.start();
(window as any).__modes = { game, engine, go };
document.body.dataset.ready = "1";
