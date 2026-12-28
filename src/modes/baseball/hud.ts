// What is always on screen: the line score in the place of Kubb's score plate, its lights
// for batons and strikes, and the line under it. And the question the lag leaves: its
// winner bats first or last.
import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { button, clear, h } from "../../ui/dom.ts";
import { bump } from "../../ui/motion.ts";
import { lineTable, lights } from "./score.ts";
import {
  batting,
  firstLine,
  homeOf,
  inningsOf,
  lagSays,
  saidOf,
  status,
} from "./words.ts";
import { seatLabel } from "../../ui/bot-words.ts";
import { flashEl } from "./moments.ts";

export function hud(ctx: ModeContext, park: Record<string, any>) {
  const name = (X: string) => ctx.side(X).name;
  const said = saidOf(ctx);
  // whose throw it is, on a side of several
  const batter = (need: Record<string, any> | null, view: any) =>
    ctx.side(batting(view)).said
      ? seatLabel(need?.setup?.thrower?.name)
      : undefined;
  const table = h("div.bb-table");
  const foot = h("div.bb-foot");
  const plate = h("div.bb-plate", { "data-test": "line-score" }, table, foot);
  const pill = h("div.bb-pill", { "data-test": "half", role: "status" });
  const first = h("div.bb-pill.bb-first", {
    "data-test": "hit-first",
    role: "status",
    hidden: true,
  });
  const box = h("div.bb-hud", plate, pill, first);
  const ask = h("div.bb-ask");
  ctx.root.append(box, ask);

  // the page's header keeps clear of it (style.css), and what stands under the header
  const doc = document.documentElement;
  // The rail has its own ResizeObserver. Let WebKit finish delivering
  // both measurements before resizing the rail under the score.
  let pending: any = null;
  const sized = () => {
    if (pending !== null) return;
    pending = requestAnimationFrame(() => {
      pending = null;
      doc.style.setProperty("--bb-h", `${box.offsetHeight}px`);
    });
  };
  const seen =
    typeof ResizeObserver === "function" ? new ResizeObserver(sized) : null;
  seen?.observe(box);

  let key = "";
  let was: any = null; // the view shown before
  let opening: any = null;

  function footOf(view: Record<string, any>) {
    if (view.phase === "lag" || view.phase === "choose")
      return [
        h("span", phrase("One baton each at the king")),
        // (whoever came by a link did not pick it)
        inningsOf(view) === 6
          ? null
          : h("b", sentence`${inningsOf(view)} innings`),
      ].filter(Boolean);
    if (view.phase === "throwoff") {
      const t = view.throwoff ?? {};
      return [view.away, homeOf(view)].map((X) =>
        h(
          "span.bb-reply",
          h("span.bb-reply-name", name(X)),
          h(
            "b",
            { class: t[X] ? `bb-${t[X]}` : "" },
            t[X] === "hit"
              ? phrase("Hit")
              : t[X] === "miss"
                ? phrase("Miss")
                : "–",
          ),
        ),
      );
    }
    const n = view.batonsLeft ?? 0;
    return [
      h(
        "span.bb-count",
        { role: "img", "aria-label": sentence`${n} batons left` },
        phrase("Batons"),
        lights(6, n, "baton"),
        view.unlimited
          ? h(
              "span.bb-more",
              { title: phrase("Batons keep coming in the last inning") },
              "+6",
            )
          : null,
      ),
      h(
        "span.bb-count",
        { role: "img", "aria-label": sentence`${view.strikes} of 3 strikes` },
        phrase("Strikes"),
        lights(3, view.strikes, "strike"),
      ),
    ];
  }

  function update(view: Record<string, any>, need: Record<string, any> | null) {
    park.view = view;
    const names = [name("A"), name("B")];
    const next = JSON.stringify([
      view.phase,
      view.away,
      view.inning,
      view.half,
      view.strikes,
      view.batonsLeft,
      view.unlimited,
      view.line,
      view.throwoff,
      names,
    ]);
    if (next !== key) {
      key = next;
      clear(table).append(lineTable(view, ctx.side));
      clear(foot).append(...footOf(view));
      plate.dataset.phase = view.phase;
      for (const X of ["A", "B"])
        for (const k of ["R", "K"])
          if (was && (view.line?.[X]?.[k] ?? 0) > (was.line?.[X]?.[k] ?? 0))
            bump(
              table.querySelector(`tr[data-team="${X}"] .bb-${k}`),
              "bb-bump",
            );
    }
    const words = status(view, need, said, batter(need, view));
    if (pill.textContent !== words) pill.textContent = words;
    const red = firstLine(view, need);
    if (first.textContent !== red) first.textContent = red;
    first.hidden = !red;
    pill.dataset.team = view.phase === "play" ? batting(view) : "";
    if (view.phase === "choose") question(view, need);
    else {
      clear(ask);
      ask.dataset.open = "";
      // the choice is made: say so, over the pitch as the first batter comes up
      if (was?.phase === "choose" && view.phase === "play") {
        opening?.remove();
        opening = flashEl(ctx, {
          word: phrase("Play ball!"),
          sub: lagSays(was.chooser, view, said),
          tone: "good",
          ms: 2600,
        });
        ctx.root.append(opening);
        setTimeout(() => opening?.remove(), 2600);
      }
    }
    was = view;
  }

  function question(
    view: Record<string, any>,
    need: Record<string, any> | null,
  ) {
    const chooser = view.chooser;
    const mine =
      chooser && ctx.mySide() === chooser && !need?.cpu && ctx.myTurn();
    const open = mine ? "mine" : sentence`theirs ${said(chooser ?? "A")}`;
    if (ask.dataset.open === open) return;
    ask.dataset.open = open;
    clear(ask);
    if (!mine) {
      ask.append(
        h(
          "div.bb-card.bb-wait",
          { role: "status", "data-test": "lag-wait" },
          h("p.bb-eyebrow", phrase("The lag")),
          h(
            "p",
            sentence`${said(chooser ?? "A")} is choosing to bat first or last.`,
          ),
        ),
      );
      return;
    }
    const send = (bat: any) => {
      const said = ctx.act({ act: "choose", bat });
      if (said?.ok === false)
        why.textContent = phrase("Try again in a moment.");
    };
    const why = h("p.bb-why", { role: "status" });
    const pick = (bat: string, title: any, line: any, kind: string) =>
      button("", () => send(bat), `${kind} bb-bat`, {
        "data-test": `bat-${bat}`,
        "aria-label": `${title}: ${line}`,
      });
    const last = pick(
      "last",
      phrase("Home", "baseball"),
      phrase("Bat last"),
      "go",
    );
    last.append(
      h("b", phrase("Home", "baseball")),
      h("span", phrase("Bat last")),
    );
    const first = pick(
      "first",
      phrase("Away", "baseball"),
      phrase("Bat first"),
      "",
    );
    first.append(
      h("b", phrase("Away", "baseball")),
      h("span", phrase("Bat first")),
    );
    ask.append(
      h(
        "div.bb-card",
        {
          role: "dialog",
          "aria-label": phrase("You won the lag"),
          "data-test": "lag-choice",
        },
        h("p.bb-eyebrow", phrase("The lag")),
        h("h2", phrase("You won the lag")),
        h("div.bb-bats", first, last),
        h(
          "p.bb-small",
          phrase(
            "Home bats in the bottom of each inning, so home has the last word.",
          ),
        ),
        why,
      ),
    );
    last.focus({ preventScroll: true });
  }

  return {
    update,
    destroy() {
      seen?.disconnect();
      if (pending !== null) cancelAnimationFrame(pending);
      doc.style.removeProperty("--bb-h");
      opening?.remove();
    },
  };
}
