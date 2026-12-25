// What a player picks before a mode's game (docs/MODES.md "Options"): Baseball Kubb's
// innings. The list is the engine's (`modes`, engine 4.0.10): [{ id, name, default,
// choices: [{ value, label, text }] }], so a mode's next option needs nothing here. What
// is picked is { [id]: value } with every default left out, as the engine keeps it: a game
// that picks nothing is the game it always was.
import { phrase } from "../game/translate.ts";
import { h } from "../ui/dom.ts";

// The options mode `id` has on this engine; none on one from before it had any.
export function optionsIn(engine, id) {
  const list = engine.call("modes", {})?.modes;
  const def = (Array.isArray(list) ? list : []).find((m) => m.id === id);
  return Array.isArray(def?.options) ? def.options : [];
}

const choiceOf = (option, value) =>
  option.choices.find((c) => c.value === value) ?? null;

// The value an option has with `picked`: its default when nothing, or nothing offered, is.
export const optionValue = (option, picked) =>
  (choiceOf(option, picked?.[option.id]) ?? { value: option.default }).value;

// `picked` held to the options: what is offered and is not the default.
export function pickedOptions(options, picked) {
  const out: Record<string, any> = {};
  for (const o of options ?? []) {
    const value = optionValue(o, picked);
    if (value !== o.default) out[o.id] = value;
  }
  return out;
}

// Every option's value, the defaults too.
export const allOptions = (options, picked) =>
  Object.fromEntries(
    (options ?? []).map((o) => [o.id, optionValue(o, picked)]),
  );

// What was picked, said: ["9 innings"]. Nothing for a default, and with `all` that too.
export const optionWords = (
  options,
  picked,
  { all = false }: { all?: boolean } = {},
) =>
  (options ?? [])
    .filter((o) => all || optionValue(o, picked) !== o.default)
    .map((o) => phrase(choiceOf(o, optionValue(o, picked))?.text))
    .filter(Boolean);

// A few words with what was picked after them: "Final, 9 to 7 · 9 innings".
export const withOptions = (line, options, picked) =>
  [line, ...optionWords(options, picked)].filter(Boolean).join(" · ");

// The rows to pick from.
export const optionRows = (options, picked, onPick) =>
  options.map((o) =>
    h(
      "div.mode-option",
      { role: "group", "aria-label": phrase(o.name), "data-option": o.id },
      h("span.mode-option-name", { "aria-hidden": "true" }, phrase(o.name)),
      h(
        "span.mode-option-choices",
        o.choices.map((c) =>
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
