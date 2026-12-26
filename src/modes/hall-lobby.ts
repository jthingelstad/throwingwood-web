// The lobby of a game with a lane for each player (docs/MODES.md "With a friend"; Kubb 99):
// one list of its eight places, the people in the order they take their lanes, then the
// computers that fill the rest. Nobody is shown a side. The host picks how well the computers
// play and presses START, with one person here or eight; the others read who it waits for.
import { sentence, wordTable } from "../game/translate.ts";
import { faceImg } from "../ui/art.ts";
import { seatLabel } from "../ui/bot-words.ts";
import { h, clear } from "../ui/dom.ts";
import { lobbyOf } from "../net/lobby.ts";
import { LOBBY_WORDS, ModeLobby } from "./lobby.ts";

export const HALL_WORDS = wordTable({
  host: "Start when everyone is here",
  waits: (name: any) => sentence`Waiting for ${name} to start`,
  fill: "Computers take the empty places.",
  full: "All the places are taken",
  fullLine: "You watch this one.",
  away: (name: any) => sentence`${name} (away)`,
});
const T = HALL_WORDS;

// The people with a place on `doc`, in the order they take their lanes (the engine's
// pitch.lineup): A1, B1, A2, B2, ... `there`: the ids the pitch still knows.
export function hallPeople(doc: any, there: any) {
  const { A, B } = lobbyOf(doc).teams;
  const out: string[] = [];
  for (let i = 0; i < Math.max(A.length, B.length); i++)
    for (const id of [A[i], B[i]]) if (id && there.has(id)) out.push(id);
  return out;
}

export class HallLobby extends ModeLobby {
  constructor(
    cards: Record<string, any>,
    mod: Record<string, any>,
    hooks: Record<string, any>,
  ) {
    super(cards, mod, hooks);
    this.el.classList.add("hall-lobby");
    this.el.querySelector(".kicker").append(` · ${hooks.gameName()}`);
    this.places.classList.add("hall-places");
  }

  update({
    you,
    doc,
    members,
    status,
    nameOf,
    faceOf,
    host,
  }: Record<string, any>) {
    const { lanes, seats } = this.hooks.hall();
    const known = new Map<string, any>(
      (members ?? []).map((m: Record<string, any>) => [m.id, m]),
    );
    const people = hallPeople(doc, known);
    const mine = people.includes(you);
    const hosts = host === you && mine;
    const full = people.length >= Math.min(lanes, 2 * seats);
    const [title, line] = hosts
      ? [T.host, T.fill]
      : mine
        ? [T.waits(nameOf(host)), T.fill]
        : this.joining
          ? [LOBBY_WORDS.opening, ""]
          : full
            ? [T.full, T.fullLine]
            : [LOBBY_WORDS.watching, LOBBY_WORDS.watchingLine];
    this.title.textContent = title;
    this.line.textContent =
      status === "reconnecting" ? LOBBY_WORDS.reconnecting : line;
    this.line.hidden = !this.line.textContent;
    this.startBtn.hidden = !hosts;
    this.shareBtn.hidden = full || !mine;
    this.shareBtn.classList.toggle("go", !hosts);
    this.otherBtn.hidden = !this.hooks.other?.();
    this.showOptions(doc?.variantOptions, hosts);
    this.places.hidden = this.joining;
    // the computers as the engine names them at START
    const bots = Object.values(this.hooks.lineup()?.players ?? {})
      .map((list) => list?.[0])
      .filter((p) => p?.cpu);
    clear(this.places);
    for (const id of people) {
      const name = nameOf(id);
      const away = known.get(id)?.connected === false;
      this.places.append(
        h(
          "li",
          { class: away ? "open" : null, "data-place": "person" },
          faceOf ? faceImg(faceOf(id) ?? {}, 28) : null,
          h(
            "span",
            id === you ? LOBBY_WORDS.you(name) : away ? T.away(name) : name,
          ),
        ),
      );
    }
    for (const p of bots.slice(0, lanes - people.length))
      this.places.append(
        h(
          "li.open",
          { "data-place": "computer" },
          faceImg({ bot: p.level }, 28),
          h("span", seatLabel(p.name)),
        ),
      );
    this.showShut();
  }
}
