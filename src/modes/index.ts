import { wordTable } from "../game/translate.ts";

// The game modes this page can play beside Kubb. Kubb is not in the list: it is the game
// with no mode. One line a mode; removing one is deleting its folder and its line. Shared
// code asks this list and the mode's module, and never names a mode (docs/MODES.md).
//
// `variant` is a mode's key in code, on the wire and in storage; players see "mode".
const MODES = {
  baseball: () => import("./baseball/index.ts"),
  power: () => import("./power/index.ts"),
  speed: () => import("./speed/index.ts"),
};

// Their names, for a list that shows a mode without fetching its code (each the name its
// module gives: tests/modes/home.test.mjs).
const NAMES = wordTable({
  baseball: "Baseball Kubb",
  power: "Power Kubb",
  speed: "Speed Kubb",
});

// Mode `id`'s name, or null for one this page does not carry.
export const modeName = (id: string | undefined) =>
  hasMode(id) ? NAMES[id!] : null;

// The games of a mode that has several, by the engine's ids (each the name its module gives).
const GAMES = wordTable({
  kingrace: "King Race",
  many: "Kubb 99",
});

// What is played on a pitch, from a row or a record of it: the game's name, its mode's
// where the mode is one game, or null where Kubb is (or a mode this page does not carry).
export const playedName = (p: Record<string, any> | null | undefined) =>
  hasMode(p?.variant)
    ? Object.hasOwn(GAMES, p!.game ?? "")
      ? (GAMES as Record<string, any>)[p!.game]
      : modeName(p!.variant)
    : null;
// Its picture (src/ui/scene-picture.ts): the mode's place, or Kubb's scene there.
export const playedPicture = (p: Record<string, any> | null | undefined) =>
  hasMode(p?.variant) ? p!.variant : (p?.scene ?? "day");

// Modes this page carries that the site does not open yet, whatever its engine plays: the
// deploy build leaves them out of the page's `modeEngine.modes` (tools/build.mjs), so
// nobody is offered one and a link to one says it is not on the site yet. A local build
// opens them. Opening a mode is taking its id out of here.
export const NOT_OPEN: any[] = [];

const loaded = new Map<any, any>();

// Whether this page carries mode `id`.
export const hasMode = (id: string | undefined | null) =>
  typeof id === "string" && Object.hasOwn(MODES, id);

// Every mode this page carries, in the home screen's order.
export const modeIds = () => Object.keys(MODES);

// The modes an account may play here, in the home screen's order: what the api's
// `account.modes` lists (absent for nearly everybody) and this page carries.
export function modesFor(account: Record<string, any> | null) {
  const mine = Array.isArray(account?.modes) ? account.modes : [];
  return modeIds().filter((id) => mine.includes(id));
}

// Mode `id`'s module, its code fetched the first time it is asked for. Rejects for an id
// this page does not carry, and when the code cannot be fetched (asked again, it tries
// again).
export function loadMode(id: string) {
  if (!hasMode(id)) return Promise.reject(new Error("no such mode"));
  if (!loaded.has(id)) {
    const p = (MODES as Record<string, any>)
      [id]()
      .then((m: Record<string, any>) => m.default);
    p.catch(() => loaded.delete(id));
    loaded.set(id, p);
  }
  return loaded.get(id);
}
