// "Play something else" (docs/MODES.md): the host picks another game mode, or Kubb, and
// everyone on the pitch goes to a new pitch in it. A pitch keeps its mode for life, so the
// host's page makes the new one, tells the pitch (backend/pitch-server/PROTOCOL.md section
// 5 "move"), and goes there too. Only a page whose account has game modes is given this.
import { phrase, wordTable } from "../game/translate.js";
import { h, button } from "../ui/dom.js";
import { goTo } from "../game/leave-guard.js";
import { PITCH_CODE } from "../net/pitch-client.js";

export const OTHER_WORDS = wordTable({
  title: "Play something else",
  line: "Everyone here comes along.",
  // its row in the Kubb lobby's menu
  row: "Another game, with everyone here",
  pick: "PICK",
  waiting: "Waiting for the others",
  back: "BACK",
  going: "Taking everyone there…",
  failed: "That did not work. Try again in a moment.",
  slowDown: "You have made a lot of games just now. Try again in a while.",
  // said to a player who cannot go with the others: it names no mode
  left: "The others went to play something else",
});
const T = OTHER_WORDS;

// A watcher who was moved may arrive before any player does, and the pitch server lets
// nobody watch an empty pitch. The address to try next, a few seconds on, counting the
// tries in `moved`; null when nobody was moved here or they have been tried.
export const MOVED_WAIT = { ms: 3000, tries: 12 };
export function movedAgain(href) {
  const u = new URL(href);
  const n = Number(u.searchParams.get("moved"));
  if (!(n >= 1 && n < MOVED_WAIT.tries)) return null;
  u.searchParams.set("moved", String(n + 1));
  return u.toString();
}

// Makes the pitch in `variant` (null: Kubb), and sends everyone to it. Resolves with the
// new code, or throws, with nobody moved.
export async function moveEveryone({ room, api, variant, scene = "day" }) {
  const rec = await api.makePitch({
    mode: "invite",
    ...(variant ? { variant } : { scene }),
  });
  const to = rec?.code ?? "";
  if (!PITCH_CODE.test(to)) throw new Error("no pitch was made");
  await room.move(to, variant);
  return to;
}

// The card, over whatever is open: the other modes, one tap each. games: [{ id, name, line, art, beta }], this pitch's
// own left out. hooks: { move(id) -> Promise<code>, href(code, id) }.
export function openOther(root, games, { move, href }) {
  const note = h("p.lobby-note", { role: "status", hidden: true });
  const say = (text) => {
    note.textContent = text;
    note.hidden = !text;
  };
  const go = async (id) => {
    for (const b of el.querySelectorAll("button")) b.disabled = true;
    say(T.going);
    try {
      goTo(href(await move(id), id));
    } catch (err) {
      for (const b of el.querySelectorAll("button")) b.disabled = false;
      say(err?.code === "slow-down" ? T.slowDown : T.failed);
    }
  };
  const el = h(
    "div.card.notice-card.mode-other",
    { "data-test": "mode-other", role: "dialog", "aria-label": T.title },
    h("h2.display", T.title),
    h("p", T.line),
    h(
      "div.mode-others",
      games.map((g) =>
        h(
          "button",
          {
            type: "button",
            "data-test": `other-${g.id ?? "kubb"}`,
            onclick: () => go(g.id),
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
      button(T.back, () => close(), "quiet", { "data-test": "other-back" }),
    ),
  );
  const was = document.activeElement;
  const scrim = h("div.scrim.other-scrim", el);
  const close = () => {
    scrim.remove();
    was?.focus?.({ preventScroll: true });
  };
  root.append(scrim);
  el.querySelector("button")?.focus({ preventScroll: true });
  return { el, close };
}
