// What a player picks before a mode's game (docs/MODES.md "Options"): Baseball Kubb's
// innings. The list is the engine's (`modes`, engine 4.0.10): [{ id, name, default,
// choices: [{ value, label, text }] }], so a mode's next option needs nothing here. What
// is picked is { [id]: value } with every default left out, as the engine keeps it: a game
// that picks nothing is the game it always was.
import { phrase } from "../game/translate.ts";
import { h } from "../ui/dom.ts";

const modeIn = (engine: Record<string, any>, id: any) => {
  const list = engine.call("modes", {})?.modes;
  return (Array.isArray(list) ? list : []).find((m) => m.id === id);
};

// A game of mode `id` whose shared pitch has a lane for each player (Kubb 99, engine 4.1.4):
// { seats, lanes, options }, `seats` the most on each side of the lobby's document and
// `options` the pitch's own; null for a game of two sides.
export function hallIn(engine: any, id: any, game: string | null) {
  if (!game) return null;
  return (
    modeIn(engine, id)?.games?.find((g: Record<string, any>) => g.id === game)
      ?.pitch ?? null
  );
}

// The options mode `id` has on this engine; none on one from before it had any. `game`: one of
// its games played in lanes, which has its pitch's.
export function optionsIn(engine: any, id: any, game: string | null = null) {
  const options = game
    ? hallIn(engine, id, game)?.options
    : modeIn(engine, id)?.options;
  return Array.isArray(options) ? options : [];
}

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
      phrase(choiceOf(o, optionValue(o, picked))?.text),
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
      { role: "group", "aria-label": phrase(o.name), "data-option": o.id },
      h("span.mode-option-name", { "aria-hidden": "true" }, phrase(o.name)),
      h(
        "span.mode-option-choices",
        o.choices.map((c: { label: string; text: string; value: number }) =>
          h(
            "button",
            {
              type: "button",
              "aria-pressed": String(c.value === optionValue(o, picked)),
              "aria-label": phrase(c.text),
              "data-value": String(c.value),
              onclick: () => onPick(o.id, c.value),
            },
            phrase(c.label),
          ),
        ),
      ),
    ),
  );
