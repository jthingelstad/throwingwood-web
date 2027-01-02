// King Race's two screens: the end (your time, theirs, the splits, your best, REMATCH)
// and the rules on one screen.
import type { ModeContext } from "../types.ts";
import { phrase, sentence } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { endCard } from "../end-card.ts";
import { rulesPage } from "../rules-page.ts";
import { laneName } from "./race.ts";
import { endShade } from "./end-shade.ts";
import { keyNamed } from "../../game/inputs.ts";
import {
  VERDICT,
  tooCloseHead,
  watchVerdict,
  whenItStands,
} from "./verdict.ts";
import { batonGlyph, kingGlyph, kubbGlyph } from "./glyphs.ts";
import {
  WORDS,
  bestOf,
  clock,
  finish,
  finishes,
  keepBest,
  kubbsOf,
  progressOf,
  raceOrder,
  rivalOf,
} from "./words.ts";
import { finishPlace, tellApart } from "./many-view.ts";

const glyph = (svg: string, cls = "") => {
  const el = h(`i.sp-g${cls}`);
  el.innerHTML = svg;
  return el;
};

// What the end says first: who won, and how. The engine's endings (race.lua): "king" (first
// to the king), "last" (the other lane went out: an early king, or left), "out" (every
// lane went out), "time" (most kubbs down at the limit), "dead heat". A lane's `out` says
// why it went out: "early" or "left".
function headline(
  need: Record<string, any>,
  view: Record<string, any>,
  side: string,
  nameOf: (...args: any[]) => any,
  player: any,
) {
  const winner = need?.over?.winner ?? need?.winner ?? null;
  const how = need?.over?.how ?? need?.how ?? null;
  const won = winner != null && winner === side;
  const other = rivalOf(view, side);
  const order = raceOrder(view);
  const crowd = order.length > 2;
  const them = nameOf(other);
  const outOf = (X: string) => view?.lanes?.[X]?.out ?? null;
  const title =
    winner == null
      ? WORDS.dead
      : winner === player
        ? phrase("You win")
        : sentence`${nameOf(winner)} wins`;
  if (how === "dead heat") return { won, title, why: WORDS.deadWhy };
  if (how === "time")
    return {
      won,
      title,
      why: sentence`Most kubbs down at ${clock(view?.limit ?? 300000, { tenths: false })}`,
    };
  // of more than two: the last one in, or how far down you came
  if (crowd) {
    if (player && !won && outOf(side) === "early")
      return {
        won,
        title: WORDS.early,
        why: sentence`The king fell before your ${kubbsOf(view)} kubbs`,
      };
    if (how === "last" || how === "out")
      if (won || !player)
        return { won, title, why: phrase("The last one left") };
    if (player && !won)
      return {
        won,
        title,
        why: sentence`You came ${finishPlace(order.indexOf(side) + 1)} of ${order.length}`,
      };
    return { won, title, why: null };
  }
  if (how === "last" || how === "out" || how === "early") {
    const mine = outOf(side);
    if (player && !won && (mine === "early" || how === "early"))
      return {
        won,
        title: WORDS.early,
        why: sentence`The king fell before your ${kubbsOf(view)} kubbs`,
      };
    const theirs = outOf(other);
    if (won && (theirs === "early" || how === "early"))
      return { won, title, why: sentence`${them} toppled the king early` };
    if (won && theirs === "left")
      return { won, title, why: sentence`${them} left the race` };
    if (player && !won && mine === "left")
      return { won, title, why: phrase("You left the race") };
  }
  return { won, title, why: null };
}

// The big number: your time; lost, the winner's, and how far you got under it. A race won
// before your king (the other left, or toppled theirs early) has neither: nobody finished.
export function bigTime({
  need,
  view,
  side,
  player,
  nameOf,
}: {
  need?: any;
  view?: any;
  side?: any;
  player?: any;
  nameOf?: any;
}) {
  const other = rivalOf(view, side);
  const me = view?.lanes?.[side] ?? {};
  const them = view?.lanes?.[other] ?? {};
  const over = need?.over ?? need;
  // finished times in hundredths; thousandths where yours and theirs read the same
  const [mine, theirs] = finishes(me.time, them.time);
  if (me.time != null) return { big: mine, under: null };
  if (me.out) return { big: phrase("Out"), under: null };
  // the headline says most kubbs down won; the splits say how many
  if (over?.how === "time")
    return {
      big: clock(view?.limit ?? 300000, { tenths: false }),
      under: null,
    };
  // nor has a race that ran out level: a dead heat with no king down
  if (over?.winner === side || them.time == null)
    return { big: null, under: null };
  const kubbs = kubbsOf(view);
  const n = progressOf(me, kubbs);
  const got =
    n >= kubbs
      ? phrase("Your king was open")
      : sentence`You had ${n} of ${kubbs} kubbs down`;
  return {
    big: theirs,
    under: player ? sentence`${nameOf(other)}'s time. ${got}.` : null,
  };
}

// A way on from either game's end card, in the race's own look: Rematch, the rest as links.
export const endWay = (id: string, words: any, onclick: any, attrs: any) =>
  h(
    id === "again" ? "button.sp-rematch" : "button.sp-home",
    {
      type: "button",
      ...attrs,
      ...(id === "again" ? { "data-test": "speed-rematch" } : {}),
      onclick,
    },
    id === "again" ? WORDS.rematch : words,
  );

// The ways on in a row: PLAY AGAIN, and the links together, under it where the row is short.
export const endWays = (again: any, ...links: any[]) =>
  h("div.sp-end-go", again, h("div.sp-end-links", ...links));

// The top of either game's end card: who won, and how. It can change once shown
// (verdict.ts), and is read out when it does.
export function endHead() {
  const title = h("h2.sp-word.sp-end-title");
  const why = h("p.sp-end-why.sp-word");
  const el = h("div.sp-end-head", { role: "status" }, title, why);
  const put = (
    card: Record<string, any>,
    { won, title: words, why: more }: { won?: any; title?: any; why?: any },
  ) => {
    title.textContent = words;
    why.textContent = more ?? "";
    why.hidden = !more;
    card.classList.toggle("sp-won", !!won);
    card.setAttribute("aria-label", words);
  };
  return {
    el,
    say(
      card: any,
      state: string,
      head: Record<string, any>,
      close: (...args: any[]) => any,
    ) {
      el.dataset.state = state;
      put(
        card,
        state === "held"
          ? { title: VERDICT.held, why: VERDICT.heldWhy }
          : state === "close"
            ? close()
            : head,
      );
    },
  };
}

export function end(ctx: ModeContext) {
  const root = h("div.sp-end", { "data-test": "speed-end" });
  const unshade = endShade(root);
  ctx.root.append(root);
  let shown: any = null;
  let unwatch: any = null;
  let unkeep: any = null;
  return {
    show(need: Record<string, any>, view: Record<string, any>) {
      // A watcher sees the winner's splits and time first. The race's
      // camera lane does not make the watcher a player.
      const player = ctx.mySide();
      const side =
        player ?? need?.over?.winner ?? need?.winner ?? view?.lane ?? "A";
      if (shown === view) return;
      shown = view;
      tellApart(view);
      const crowd = Object.keys(view?.lanes ?? {}).length > 2;
      // (two: yours first; more: as they finished)
      const rows = crowd ? raceOrder(view) : [side, rivalOf(view, side)];
      const nameOf = (X: string | number) =>
        X === player
          ? phrase("You")
          : laneName(ctx, view?.lanes?.[X], X, sentence`Lane ${X}`);
      const me = view?.lanes?.[side] ?? {};
      const head = headline(need, view, side, nameOf, player);

      const { big, under } = bigTime({ need, view, side, player, nameOf });

      // the splits: each kubb's time, and the king's, the fastest marked
      const cols = [0, 1, 2, 3, 4, 5];
      // the king's split is the lane's time (the race keeps the five kubbs' splits)
      const at = (lane: Record<string, any>, i: number) =>
        lane.splits?.[i] ?? (i === 5 ? lane.time : null);
      const cell = (X: string, i: number) => {
        const t = at(view?.lanes?.[X] ?? {}, i);
        const others = rows
          .filter((Y) => Y !== X)
          .map((Y) => at(view?.lanes?.[Y] ?? {}, i))
          .filter((o) => o != null);
        const faster = t != null && others.every((o) => t < o);
        // (in thousandths beside another that reads the same)
        const same = others.find((o) => t != null && finish(o) === finish(t));
        return h(`td${faster ? ".sp-fast" : ""}`, finishes(t, same ?? null)[0]);
      };
      // Both names can be long when watching. Let each wrap by word.
      const nameCell = (X: string) => {
        const name = nameOf(X);
        const words =
          X === player
            ? name
            : name
                .split(/\s+/)
                .flatMap((w: any, i: any) => [
                  i ? " " : "",
                  h("span.sp-name-word", w),
                ]);
        return h("th", { scope: "row" }, words);
      };
      const table = h(
        `table.sp-splits${crowd ? ".sp-splits-crowd" : ""}`,
        h(
          "thead",
          h(
            "tr",
            h("th", { scope: "col" }, h("span.visually-hidden", phrase("Who"))),
            cols.map((i) =>
              h(
                "th",
                {
                  scope: "col",
                  "aria-label":
                    i < 5 ? sentence`Kubb ${i + 1}` : phrase("King"),
                },
                i < 5 ? glyph(kubbGlyph()) : glyph(kingGlyph(), ".sp-k"),
              ),
            ),
            h(
              "th",
              { scope: "col", "aria-label": phrase("Batons") },
              glyph(batonGlyph(), ".sp-bt"),
            ),
          ),
        ),
        h(
          "tbody",
          ...rows.map((X) =>
            h(
              X === side ? "tr.sp-me" : "tr",
              nameCell(X),
              cols.map((i) => cell(X, i)),
              h("td", String(view?.lanes?.[X]?.batons ?? 0)),
            ),
          ),
        ),
      );

      // your best: a time counts for it once the race is known to stand
      const bestLine = h("p.sp-end-best");
      // (a faster time than it is about to be the new one: nothing until then)
      const sayBest = () => {
        const best = bestOf(view?.game);
        if (best != null && me.time != null && me.time < best) return;
        bestLine.textContent =
          best != null ? sentence`Your best ${finish(best)}` : "";
      };
      const keep = () => {
        const before = keepBest(view?.game, me.time);
        if (me.time == null || (before != null && me.time >= before))
          return sayBest();
        bestLine.replaceChildren(
          h(
            "b.sp-new",
            before == null
              ? phrase("Your first King Race time")
              : sentence`New best, ${finish(before - me.time)} faster`,
          ),
        );
      };
      const top = endHead();
      const paid = ctx.actions?.paid?.() || null;
      const card = endCard(
        ctx,
        "div.sp-end-in",
        { title: head.title, way: endWay },
        ({
          again,
          other: elsewhere,
          home,
          games,
        }: {
          again?: any;
          other?: any;
          home?: any;
          games?: any;
        }) => [
          top.el,
          big
            ? h("p.sp-end-time.sp-word", { "data-test": "speed-end-time" }, big)
            : null,
          under ? h("p.sp-end-under", under) : null,
          bestLine,
          h("div.sp-splits-wrap", table),
          paid,
          endWays(again, elsewhere, home, games),
        ],
      );
      if (player) {
        sayBest();
        unkeep = whenItStands(
          view,
          paid,
          { won: head.won, time: me.time },
          keep,
        );
      }
      unwatch?.();
      unwatch = watchVerdict(view, paid, (state, row) => {
        top.say(card.el, state, head, () => tooCloseHead(view, row, side));
      });
      root.replaceChildren(card.el);
      card.focus();
    },
    // (gone for a rematch, the time is still kept once the race's row has it)
    destroy({ replaced = false }: { replaced?: boolean } = {}) {
      unwatch?.();
      if (replaced) unkeep?.();
      unshade();
      root.remove();
    },
  };
}

// King Race's rules, one line each.
export const kingRules = () => [
  phrase(
    "Everyone gets a pitch of their own, side by side, and as many batons as they can throw.",
  ),
  phrase(
    "At GO, knock down your five baseline kubbs. Every throw is from your baseline.",
  ),
  phrase("Then the king. First king down wins."),
  phrase("Topple the king before your five are down and you are out."),
  phrase("After five minutes, the most kubbs down wins."),
];

// The second game's, its numbers the view's (`many`) where there is one.
export function manyRules(view: Record<string, any> | null) {
  const n = view?.lanes ? Object.keys(view.lanes).length : 8;
  const max = view?.many?.fieldMax ?? 5;
  const out = view?.many?.cracksOut ?? 3;
  return [
    sentence`${n} players, each on their own pitch, all at once. The last one left wins.`,
    phrase(
      "A kubb you knock down flies to a rival, or stops one coming at you.",
    ),
    phrase(
      "Kubbs sent to you stand in your field, with their sender's number. Take those first, then your five, then the king.",
    ),
    sentence`Your field holds ${max}. One more and your pitch cracks. ${out} cracks and you are out.`,
    phrase("Clear it all, king too, to mend a crack and send more."),
    phrase("King down early and you are out. Later on, each kubb sends more."),
  ];
}

// The rules on one screen: the game being played's, or with no game (from Home) both, King
// Race's first and the second game's under its own line (its name is the engine's, and
// there is no engine here).
export function how(ctx: ModeContext) {
  const view = ctx.view?.() ?? null;
  const rules = (list: string[]) =>
    h(
      "ol",
      list.map((words: string) => h("li", words)),
    );
  const page = rulesPage(ctx, {
    title: view?.many ? (view.many.name ?? WORDS.name) : WORDS.game,
    test: "speed-how",
    cls: "sp-how",
    body: [
      rules(view?.many ? manyRules(view) : kingRules()),
      view ? null : [h("h2", WORDS.manyLine), rules(manyRules(null))],
    ],
  });
  const key = (e: any) => {
    if (keyNamed("back", e)) ctx.close();
  };
  addEventListener("keydown", key);
  return {
    destroy() {
      removeEventListener("keydown", key);
      page.parentNode?.remove();
    },
  };
}
