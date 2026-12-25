// The avatar on a player card (accounts, Throwing Wood 2.1; the plan's "The player
// card"), still called the king on the wire and in the api (`king`). Picked from tiles
// laid out as the Scene tiles are (src/ui/scene-tiles.ts, docs/SYSTEM.md "Scene tiles"),
// each the avatar itself, a render of the engine's pieces in a scene (src/ui/art.ts).
// With every avatar (art.ts AVATARS_PICKABLE) the card keeps the avatar's id, and a card
// kept as a scene's id shows picked as that scene's king; with only kings, the nine
// scene kings and the scene's id. The names are the engine's (its Scene row).
//
//   const k = kingPicker({ choices, value, onPick })   choices: kingChoices(engine)
//   k.el, k.value(), k.set(id)
import { wordRows } from "../game/translate.ts";
import { sceneTiles } from "./scene-tiles.ts";
import { avatarChoices, avatarId, avatarImg } from "./art.ts";

export function kingPicker({
  choices,
  value = null,
  onPick = null,
}: {
  choices?: any;
  value?: any;
  onPick?: any;
}) {
  const offered = avatarChoices(choices);
  // a card kept as a scene's id (made before the 28) shows as that scene's king
  const ids = new Set(offered.map(([v]) => v));
  const pickable = (v: any) => (v == null || ids.has(v) ? v : avatarId(v));
  const t = sceneTiles({
    choices: offered,
    value: pickable(value),
    onPick,
    allowUnselected: true,
    test: "king-tile",
    dataKey: "king",
    image: (v: string) => avatarImg(v, 96),
  });
  t.el.classList.add("avatar-tiles");
  const set = t.set;
  if (set) t.set = (v) => set(pickable(v));
  return t;
}

// The engine's nine scenes as [id, name] pairs: its Scene row (pitch.optionRows), the
// same list the solo card's tiles show. engine: the page's Engine (src/engine/index.ts).
export function kingChoices(engine: Record<string, any>) {
  const rows = engine.call("pitch.optionRows", { scene: "day" }).value?.rows;
  const scene = rows?.find((r: string[]) => r[0] === "scene");
  return Array.isArray(scene?.[2]) ? wordRows(scene[2]) : [];
}
