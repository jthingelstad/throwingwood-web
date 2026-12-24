// Which ramp a Kubb 99 plays (kubb-engine modes/speed/many.lua MANY.PACES), to compare them:
// picked on the end card or in the rules, kept on the device, used from the next game on. The
// address may name one (?ramp=slow). Shown only in a game whose engine has the ramp.
import { prefs } from "../../game/prefs.js";
import { phrase } from "../../game/translate.js";
import { h } from "../../ui/dom.js";

export const RAMPS = ["slow", "steady", "quick"];
// What a new player gets. At the engine's own ("steady") nobody went out for almost two
// minutes in thirty whole games; at "quick" the first went about half a minute sooner.
export const RAMP = "quick";

const words = () => ({
  slow: [phrase("Slow"), phrase("x2 at 60 s, then every 45 s")],
  steady: [phrase("Steady"), phrase("x2 at 45 s, then every 30 s")],
  quick: [phrase("Quick"), phrase("x2 at 30 s, then every 20 s")],
});

export function rampPicked() {
  const kept = prefs.get("manyRamp", null);
  return RAMPS.includes(kept) ? kept : RAMP;
}

// The engine's option for it.
export function rampOption(search = globalThis.location?.search ?? "") {
  const named = new URLSearchParams(search).get("ramp");
  const id = RAMPS.includes(named) ? named : rampPicked();
  return id === "steady" ? true : id;
}

export function rampPick(view) {
  if (!view?.many?.ramp) return null;
  const line = h("span.many-ramp-line", { role: "status" });
  const say = () => (line.textContent = words()[rampPicked()][1]);
  const buttons = RAMPS.map((id) =>
    h(
      "button.many-ramp-b",
      {
        type: "button",
        "data-ramp": id,
        "aria-pressed": String(id === rampPicked()),
        onclick: () => {
          prefs.set("manyRamp", id);
          // (one named in the address no longer decides)
          const url = new URL(location.href);
          url.searchParams.delete("ramp");
          history.replaceState(history.state, "", url);
          for (const b of buttons)
            b.setAttribute("aria-pressed", String(b.dataset.ramp === id));
          say();
        },
      },
      words()[id][0],
    ),
  );
  say();
  return h(
    "div.many-ramp",
    {
      role: "group",
      "data-test": "many-ramp",
      "aria-label": phrase("Next game’s ramp"),
    },
    h("b.many-ramp-t", phrase("Next game’s ramp")),
    h("div.many-ramp-bs", ...buttons),
    line,
  );
}
