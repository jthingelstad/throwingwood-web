// Power Kubb (docs/MODES.md "The module"): Kubb where what you do earns power, and power
// buys a move for the next baton. The rules, prices and numbers are the engine's
// (modes/power there); this folder is the picture of them.
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import art from "./art.svg";
import scenery from "./home-background.svg";
import css from "./style.css";
import { PowerFx } from "./fx.ts";
import { hud } from "./hud.ts";
import { makeForge } from "./forge.ts";
import { end, how } from "./pages.ts";

// The one game in play: the place draws its effects, the HUD feeds them, and the moments
// are the HUD's.
const play: Record<string, any> = { fx: null, hud: null };

const forge = ({ reduced = false }: { reduced?: boolean } = {}) => {
  play.fx = new PowerFx({ reduced });
  return makeForge({ reduced, fx: play.fx });
};

export default wordTable(
  {
    id: "power",
    betaOnRelease: true,
    name: "Power Kubb",
    line: "Earn power, spend it",
    about:
      "Every kubb you topple earns power. Spend it on a move for your next baton.",
    home: wordTable(
      {
        scenery: { src: scenery, base: "#75424d" },
        place: "The Forge",
        line: "Kubb with power",
        go: "PLAY",
      },
      ["place", "line", "go"],
    ),
    // who won, once it is over (the player is A, against the computer); the power left over
    // says nothing of that
    brief: (view: Record<string, any>, need: Record<string, any>) => {
      if (need?.kind === "over") {
        const won = need.winner?.winner ?? need.winner;
        return won === "A"
          ? phrase("You won")
          : won === "B"
            ? phrase("You lost")
            : "";
      }
      return view?.power
        ? sentence`Power ${view.power.A} to ${view.power.B}`
        : "";
    },
    art,
    css,
    scenes: { forge },
    hud: (ctx: any) => (play.hud = hud(ctx, play.fx)),
    // Nothing is waited for: a throw's earnings fly while the next one is aimed.
    moments: () => ({
      play(event: any) {
        play.hud?.event(event);
      },
    }),
    end,
    how,
    fixtures: () => import("./fixtures.ts"),
  },
  ["line", "about"],
);
