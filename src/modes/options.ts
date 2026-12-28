// What a player picks before a mode's game (docs/MODES.md "Options"): Baseball Kubb's
// innings. The list is the engine's (`modes`, engine 4.0.10): [{ id, name, default,
// choices: [{ value, label, text }] }], so a mode's next option needs nothing here. What
// is picked is { [id]: value } with every default left out, as the engine keeps it: a game
// that picks nothing is the game it always was.
import { phrase } from "../game/translate.ts";
import { h } from "../ui/dom.ts";
import { lobbyOf } from "../net/lobby.ts";

const modeIn = (engine: Record<string, any>, id: any) => {
  const list = engine.call("modes", {})?.modes;
  return (Array.isArray(list) ? list : []).find((m) => m.id === id);
};

// One of a mode's games: the one named, else its first; undefined for a mode of one.
const gameIn = (mode: any, game: string | null | undefined) =>
  game
    ? mode?.games?.find((g: Record<string, any>) => g.id === game)
    : mode?.games?.[0];

// A game of mode `id` whose shared pitch has a lane for each player (Kubb 99, engine 4.1.4;
// King Race too, 4.3): { seats, lanes, fill, options }, `seats` the most on each side of the
// lobby's document and `options` the pitch's own; null for a game of two sides. No game named
// is the mode's first, as the engine has it.
export function hallIn(engine: any, id: any, game: string | null) {
  return gameIn(modeIn(engine, id), game)?.pitch ?? null;
}

// The most players a side of the lobby takes for mode `id` (six from engine 4.3, one before
// it): the lobby's seats are the engine's to say.
export function seatsIn(engine: any, id: any, game: string | null = null) {
  const mode = modeIn(engine, id);
  const one = gameIn(mode, game);
  return (one?.pitch?.seats ?? one?.seats ?? mode?.seats ?? 1) as number;
}

// The people with a place on `doc`, in the order they take their lanes (the engine's
// pitch.lineup): A1, B1, A2, B2, ... `there`: the ids the pitch still knows.
export function hallPeople(doc: any, there: any) {
  const { A, B } = lobbyOf(doc).teams;
  const out: string[] = [];
  for (let i = 0; i < Math.max(A.length, B.length); i++)
    for (const id of [A[i], B[i]]) if (id && there.has(id)) out.push(id);
  return out;
}

// The options as the lobby's rows (src/ui/lobby.ts), and what each is set to.
export const lobbyRows = (options: Record<string, any>[]) =>
  options.map((o) => ({
    k: o.id,
    label: said(o.name),
    choices: o.choices.map((c: any) => [c.value, phrase(c.label)]),
  }));
export const optionValues = (
  options: Record<string, any>[],
  picked: Record<string, any> | null | undefined,
) => Object.fromEntries(options.map((o) => [o.id, optionValue(o, picked)]));

// The options mode `id` has on this engine; none on one from before it had any. They are
// the card's before a game on this device, and a pitch's of two sides.
export const optionsIn = (engine: any, id: any) =>
  list(modeIn(engine, id)?.options);

// The options of a pitch that plays `game` of mode `id` (null: its first): a game played in
// lanes has its own, which a game on this device never asks for.
export const pitchOptionsIn = (engine: any, id: any, game: string | null) =>
  list(hallIn(engine, id, game)?.options ?? modeIn(engine, id)?.options);

const list = (options: any) => (Array.isArray(options) ? options : []);

const choiceOf = (
  option: Record<string, any>,
  value: number | string | undefined,
) =>
  option.choices.find(
    (c: { label: string; text: string; value: number | string }) =>
      c.value === value,
  ) ?? null;

// The value an option has with `picked`: its default when nothing, or nothing offered, is.
export const optionValue = (
  option: Record<string, any>,
  picked: Record<string, any> | null | undefined,
) => (choiceOf(option, picked?.[option.id]) ?? { value: option.default }).value;

// `picked` held to the options: what is offered and is not the default.
export function pickedOptions(
  options: Record<string, any>[],
  picked: Record<string, any> | null,
) {
  const out: Record<string, any> = {};
  for (const o of options ?? []) {
    const value = optionValue(o, picked);
    if (value !== o.default) out[o.id] = value;
  }
  return out;
}

// Every option's value, the defaults too.
export const allOptions = (
  options: Record<string, any>[],
  picked: { innings: number },
) =>
  Object.fromEntries(
    (options ?? []).map((o: Record<string, any>) => [
      o.id,
      optionValue(o, picked),
    ]),
  );

// The engine's own words, with "bots" for its "computers": what the game calls them.
const said = (words: string | undefined) =>
  phrase(
    words?.replace(/^Computers\b/, "Bots").replace(/\bcomputers\b/, "bots"),
  );

// What was picked, said: ["9 innings"]. Nothing for a default, and with `all` that too.
export const optionWords = (
  options: Record<string, any>[],
  picked: Record<string, any> | undefined,
  { all = false }: { all?: boolean } = {},
) =>
  (options ?? [])
    .filter(
      (o: Record<string, any>) => all || optionValue(o, picked) !== o.default,
    )
    .map((o: Record<string, any>) =>
      said(choiceOf(o, optionValue(o, picked))?.text),
    )
    .filter(Boolean);

// A few words with what was picked after them: "Final, 9 to 7 · 9 innings".
export const withOptions = (
  line: string | undefined,
  options: Record<string, any>[],
  picked: { innings: number; lights: string } | undefined,
) => [line, ...optionWords(options, picked)].filter(Boolean).join(" · ");

// The rows to pick from.
export const optionRows = (
  options: Record<string, any>[],
  picked: Record<string, any> | undefined,
  onPick: (...args: any[]) => any,
) =>
  options.map((o: Record<string, any>) =>
    h(
      "div.mode-option",
      { role: "group", "aria-label": said(o.name), "data-option": o.id },
      h("span.mode-option-name", { "aria-hidden": "true" }, said(o.name)),
      h(
        "span.mode-option-choices",
        o.choices.map((c: { label: string; text: string; value: number }) =>
          h(
            "button",
            {
              type: "button",
              "aria-pressed": String(c.value === optionValue(o, picked)),
              "aria-label": said(c.text),
              "data-value": String(c.value),
              onclick: () => onPick(o.id, c.value),
            },
            phrase(c.label),
          ),
        ),
      ),
    ),
  );
