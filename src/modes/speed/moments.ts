// King Race's moments: a word that flashes over the pitch and is gone. None of them
// holds the game (each answers at once): in a race nothing stands between one baton and
// the next, so the next aim opens under the word, never after it.
import type { ModeContext } from "../types.ts";
import { phrase } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { WORDS, finish } from "./words.ts";
import { laneName } from "./race.ts";

export function makeMoments(ctx: ModeContext, race: Record<string, any>) {
  const root = h("div.sp-calls", { "data-test": "speed-calls" });
  ctx.root.append(root);
  const timers = new Set<any>();
  let opened = false; // of a crowd, only the first king open is news

  // A word for `ms` over the pitch: `big` for yours, small under the lanes for theirs.
  function call(
    words: any,
    {
      kind = "",
      big = true,
      ms = 1100,
    }: { kind?: string; big?: boolean; ms?: number } = {},
  ) {
    const el = h(
      `div.sp-call.sp-word${big ? ".sp-big" : ".sp-small"}${kind ? `.sp-${kind}` : ""}`,
      {
        role: "status",
      },
    );
    for (const w of [].concat(words)) el.append(h("span", w));
    root.append(el);
    const t = setTimeout(
      () => {
        timers.delete(t);
        el.remove();
      },
      ctx.reduced?.() ? ms + 400 : ms,
    );
    timers.add(t);
    return el;
  }

  function play(event: any) {
    const mine =
      event.lane === (race.view?.many || race.crowd ? race.own : race.side);
    // theirs once their baton has done it on their pitch (longer while the race is held)
    const wait = mine || race.view?.many ? 0 : race.unseen(event.lane);
    if (wait > 0) {
      const t = setTimeout(() => {
        timers.delete(t);
        play(event);
      }, wait);
      timers.add(t);
    } else say(event, mine);
    // never awaited: the race goes on under the word
    return undefined;
  }

  function say(event: any, mine: boolean) {
    // the second game says its rivals' doings on its hit line (many-hud.ts), and a king
    // there is a clear, not a finish: only your own early king is said over the pitch
    if (race.view?.many && !(mine && event.kind === "earlyKing")) return;
    const crowd = !!race.crowd;
    const first = !opened;
    if (event.kind === "open") opened = true;
    if (crowd && !mine) {
      if (event.kind === "open" && !first) return;
      // (one line of theirs at a time)
      root.querySelector(".sp-small")?.remove();
    }
    const who = laneName(
      ctx,
      race.view?.lanes?.[event.lane],
      event.lane,
      phrase("They"),
    );
    switch (event.kind) {
      case "open":
        if (mine) {
          call(WORDS.open, { kind: "open", ms: 1000 });
          navigator.vibrate?.([30, 40, 30]);
        } else
          call(WORDS.openThem(who), { big: false, kind: "them", ms: 1800 });
        break;
      case "finish":
        if (mine)
          call([WORDS.finish, finish(event.t)], { kind: "finish", ms: 1600 });
        else
          call(`${who} ${finish(event.t)}`, {
            big: false,
            kind: "them",
            ms: 1800,
          });
        break;
      case "earlyKing":
        if (mine) call(WORDS.early, { kind: "out", ms: 1600 });
        else call(WORDS.earlyThem(who), { big: false, kind: "them", ms: 2000 });
        break;
      default:
        break;
    }
  }

  return {
    play,
    destroy() {
      for (const t of timers) clearTimeout(t);
      root.remove();
    },
  };
}
