// "Play something else" (docs/MODES.md): the host picks another game mode, or Kubb, and
// everyone on the pitch goes to a new pitch in it. A pitch keeps its mode for life, so the
// host's page makes the new one, tells the pitch (backend/pitch-server/PROTOCOL.md section
// 5 "move"), and goes there too: a lasting pitch for a signed-in host, a Quick Pitch for a
// guest.
import { phrase, sentence, wordTable } from "../game/translate.ts";
import { h, button } from "../ui/dom.ts";
import { goTo } from "../game/leave-guard.ts";
import { PITCH_CODE } from "../net/pitch-client.ts";

export const OTHER_WORDS = wordTable({
  title: "Play something else",
  line: "Everyone here comes along.",
  // its row in the Kubb lobby's menu
  row: "Another game, with everyone here",
  pick: "PICK",
  waiting: "Waiting for the others",
  back: "BACK",
  going: "Taking everyone there…",
  without: "GO WITHOUT THEM",
  failed: "That did not work. Try again in a moment.",
  slowDown: "You have made a lot of games just now. Try again in a while.",
  // said to a player who cannot go with the others (a pitch server before 71): it names no
  // mode
  left: "The others went to play something else",
});
const T = OTHER_WORDS;
const STAYING = (names: string) =>
  sentence`Cannot come along: ${names}. That takes the newest version of the game.`;

// A watcher who was moved may arrive before any player does, and the pitch server lets
// nobody watch an empty pitch. The address to try next, a few seconds on, counting the
// tries in `moved`; null when nobody was moved here or they have been tried.
export const MOVED_WAIT = { ms: 3000, tries: 12 };
export function movedAgain(href: string) {
  const u = new URL(href);
  const n = Number(u.searchParams.get("moved"));
  if (!(n >= 1 && n < MOVED_WAIT.tries)) return null;
  u.searchParams.set("moved", String(n + 1));
  return u.toString();
}

// Everyone loads the new pitch at once, and it seats whoever comes first. So the people who
// were playing keep playing, those a move is heard by wait before they follow (ms): whoever
// had a place where they were a little, for the host to come first and stay the host; one who
// had none longer, for a seat still free then. The host who picked, and an observer, who
// takes no seat, go at once. backend/pitch-server/PROTOCOL.md section 5 "move" gives every
// client the same numbers.
export const MOVE_AFTER = { placed: 1000, unplaced: 4000 };

// Makes the pitch in `variant` (null: Kubb), and sends everyone to it. Resolves with the
// new code, or throws, with nobody moved. `quick`: the host is a guest.
export async function moveEveryone({
  room,
  api,
  variant,
  scene = "day",
  quick = false,
}: {
  room?: any;
  api?: any;
  variant?: any;
  scene?: string;
  quick?: boolean;
}) {
  const rec = await api.makePitch({
    ...(quick ? { quick: true } : { mode: "invite" }),
    ...(variant ? { variant } : { scene }),
  });
  const to = rec?.code ?? "";
  if (!PITCH_CODE.test(to)) throw new Error("no pitch was made");
  await room.move(to, variant);
  return to;
}

// What a move says (it goes, or the others went), on the page itself: a mode's own end card
// covers the card layer. actions: [[label, fn, kind]]; each closes it.
export function sayOver(
  root: any,
  { title, actions, test }: Record<string, any>,
) {
  const scrim = h(
    "div.scrim.other-scrim",
    h(
      "div.card.notice-card",
      { "data-test": test, role: "dialog", "aria-label": title },
      h("h2.display", { role: "status" }, title),
      h(
        "div.row",
        actions.map(([label, fn, kind = "quiet"]: any[]) =>
          button(label, () => (scrim.remove(), fn()), kind),
        ),
      ),
    ),
  );
  root.append(scrim);
  scrim.querySelector("button")?.focus({ preventScroll: true });
}

// The card, over whatever is open: the other modes, one tap each. games: [{ id, name, line, art, beta }], this pitch's
// own left out. hooks: { move(id) -> Promise<code>, href(code, id), staying(id) ->
// Promise<names> }: the names of those who cannot go there, said before anybody leaves.
export function openOther(
  root: any,
  games: Record<string, any>[],
  {
    move,
    href,
    staying = async () => [],
  }: { move?: any; href?: any; staying?: (...args: any[]) => any },
) {
  const note = h("p.lobby-note", { role: "status", hidden: true });
  const say = (text: string) => {
    note.textContent = text;
    note.hidden = !text;
  };
  const all = (on: boolean) => {
    for (const b of el.querySelectorAll("button")) b.disabled = !on;
  };
  let picked: any = null;
  const pick = async (id: string) => {
    picked = id;
    without.hidden = true;
    all(false);
    // not known (an older pitch server, no answer): as before, everyone who can goes
    const names = await staying(id).catch(() => []);
    if (!names.length) return go(id);
    all(true);
    line.hidden = true;
    say(STAYING(names.join(", ")));
    without.hidden = false;
    without.focus({ preventScroll: true });
  };
  const go = async (id: string) => {
    all(false);
    say(T.going);
    try {
      goTo(href(await move(id), id));
    } catch (err) {
      all(true);
      say(err?.code === "slow-down" ? T.slowDown : T.failed);
    }
  };
  const line = h("p", T.line);
  const without = button(T.without, () => go(picked), "go", {
    "data-test": "other-without",
  });
  without.hidden = true;
  const el = h(
    "div.card.notice-card.mode-other",
    { "data-test": "mode-other", role: "dialog", "aria-label": T.title },
    h("h2.display", T.title),
    line,
    h(
      "div.mode-others",
      games.map((g: Record<string, any>) =>
        h(
          "button",
          {
            type: "button",
            "data-test": `other-${g.id ?? "kubb"}`,
            onclick: () => pick(g.id),
          },
          g.art ? h("img", { src: g.art, alt: "" }) : null,
          h(
            "span",
            h("b", g.name, g.beta ? " · " + phrase("Beta") : ""),
            g.line ? h("span", g.line) : null,
          ),
        ),
      ),
    ),
    note,
    h(
      "div.row",
      without,
      button(T.back, () => close(), "quiet", { "data-test": "other-back" }),
    ),
  );
  const was = document.activeElement as HTMLElement;
  const scrim = h("div.scrim.other-scrim", el);
  const close = () => {
    scrim.remove();
    was?.focus?.({ preventScroll: true });
  };
  root.append(scrim);
  el.querySelector("button")?.focus({ preventScroll: true });
  return { el, close };
}
