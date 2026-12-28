// Kubb 99 taught as it is played: a few words the first time each thing matters, once each
// on this browser (many-hud.ts shows them where the callouts stand, clear of the aim).
import { phrase, sentence } from "../../game/translate.ts";
import { prefs } from "../../game/prefs.ts";
import {
  crackComing,
  fieldOf,
  isIn,
  landsAlone,
  lastHit,
} from "./many-view.ts";

// what matters most first
export const TIPS = [
  {
    // what a crack is: before the first one, while there is a throw to stop it with
    id: "crack",
    when: (v: Record<string, any>, me: string, due: number) =>
      (v.lanes[me].cracks ?? 0) > 0 ||
      fieldOf(v, v.lanes[me]).n >= fieldOf(v, v.lanes[me]).max - 1 ||
      crackComing(v, v.lanes[me], due),
    words: (v: Record<string, any>) =>
      sentence`One kubb too many cracks your pitch. ${v.many?.cracksOut ?? 3} cracks and you are out.`,
  },
  {
    id: "coming",
    when: (v: Record<string, any>, me: string) =>
      (v.lanes[me].incoming ?? 0) > 0,
    words: (v: Record<string, any>) =>
      landsAlone(v)
        ? phrase("Kubbs are coming to you. Each kubb you hit stops one.")
        : phrase("Kubbs are coming to you. They land as you throw."),
  },
  {
    id: "send",
    when: (v: Record<string, any>, me: string) => !!lastHit(v, me),
    words: () => phrase("Each kubb you knock down goes to a rival."),
  },
  {
    id: "aim",
    when: () => true,
    words: () => phrase("Last one standing wins."),
  },
];

const KEY = "tips:many";
// How long one is up, ms, and how long it has to have been up to count as read.
export const TIP_MS = 5000;
const READ_MS = 2000;

// The tips of one game: at(view, me, due, now, free) is the words to show now, or "".
// `free`: nothing else stands there, and the race runs; a tip's time runs only then.
export function makeTips(store: any = prefs) {
  const kept = store.get(KEY, []);
  const seen = new Set(Array.isArray(kept) ? kept : []);
  let tip: any = null;
  let up = 0;
  let last: any = null;
  return {
    at(
      view: Record<string, any>,
      me: string | null,
      due: number,
      now: number,
      free: boolean,
    ) {
      const dt = last == null ? 0 : Math.min(100, now - last);
      last = now;
      if (!view?.many || !me || !isIn(view.lanes?.[me])) return "";
      if (!free) return "";
      up += dt;
      if (tip && up >= READ_MS && !seen.has(tip.id)) {
        seen.add(tip.id);
        store.set(KEY, [...seen]);
      }
      if (tip && up >= TIP_MS) tip = null;
      // one that matters more takes the place of one that has been read
      if (!tip || seen.has(tip.id)) {
        const next = TIPS.find((t) => !seen.has(t.id) && t.when(view, me, due));
        if (next && next !== tip) {
          tip = next;
          up = 0;
        }
      }
      return tip ? tip.words(view) : "";
    },
  };
}
