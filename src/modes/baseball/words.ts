import {
  cap,
  phrase,
  placeNumber,
  sentence,
  wordTable,
} from "../../game/translate.ts";
import { language } from "../../game/language.ts";
import { localize } from "../../game/messages.ts";
// Every word Baseball Kubb says, from the Baseball view (docs/MODES.md, `view`), the need
// and the two sides' names. Pure: tests/modes/baseball-words.test.mjs.
const COUNT = wordTable([
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
]);
export const other = (side: string) => (side === "A" ? "B" : "A");
export const homeOf = (view: Record<string, any>) => other(view.away);
export const count = (n: number) => COUNT[n] ?? String(n);
export { cap };
const many = (n: number, one: string, more = `${one}s`) =>
  `${count(n)} ${phrase(n === 1 ? one : more)}`;
export const ordinal = (n: number, context = "inning") =>
  placeNumber(
    n,
    `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`,
    context,
  );

// The side at bat: away in the top, home in the bottom, and in a throw-off away until it
// has thrown.
export function batting(view: Record<string, any>) {
  if (view.phase === "throwoff" && view.throwoff)
    return view.throwoff[view.away] == null ? view.away : homeOf(view);
  return view.half === "bottom" ? homeOf(view) : view.away;
}

// How many innings the game has: the engine's word, six since Andy Terveer's rules.
export const inningsOf = (view: Record<string, any>) =>
  view?.innings ??
  (Math.max(
    view?.line?.A?.innings?.length ?? 0,
    view?.line?.B?.innings?.length ?? 0,
  ) ||
    6);
// The last inning has rules of its own: no limit on batons, and home's walk-off.
export const lastInning = (view: Record<string, any>) =>
  (view?.inning ?? 0) >= inningsOf(view);

export const halfName = (view: Record<string, any>) =>
  `${view.half === "bottom" ? phrase("Bottom") : phrase("Top")} ${ordinal(view.inning, "half")}`;

// A game in a few words, for the list of games: "Bottom of the 4th, 3 to 3", the player's
// own side (A against the computer) first.
export function brief(view: Record<string, any>) {
  if (!view) return null;
  const runs = sentence`${view.line?.A?.R ?? 0} to ${view.line?.B?.R ?? 0}`;
  if (view.phase === "lag" || view.phase === "choose") return phrase("The lag");
  if (view.phase === "throwoff") return sentence`Throw-off, ${runs}`;
  if (view.phase === "over")
    return localize("baseball.final", {
      a: view.line?.A?.R ?? 0,
      b: view.line?.B?.R ?? 0,
    });
  return sentence`${view.half === "bottom" ? phrase("Bottom") : phrase("Top")} of the ${ordinal(view.inning)}, ${runs}`;
}

// A side's name in a sentence: a side of several is "Your side" there, not "Us".
export const saidOf = (ctx: Record<string, any>) => (X: string) => {
  const { name, said } = ctx.side(X);
  return said ?? name;
};
// The same after the first word: "No runs for your side".
const within = (name: string) =>
  [phrase("Your side"), phrase("The other side")].includes(name)
    ? name.charAt(0).toLowerCase() + name.slice(1)
    : name;

// The line under the score: the half and who does what. `batter`: whose throw it is, on a
// side of several.
export function status(
  view: Record<string, any>,
  need: Record<string, any> | null,
  name: (...args: any[]) => any,
  batter?: string,
) {
  if (view.phase === "lag")
    return phrase("The lag · closest to the king wins it");
  if (view.phase === "choose")
    return sentence`${name(view.chooser ?? "A")} won the lag`;
  if (view.phase === "over") return phrase("Final");
  const up = batter ?? name(batting(view));
  if (view.phase === "throwoff")
    return sentence`Throw-off, round ${view.throwoff?.round ?? 1} · ${up}`;
  const half = halfName(view);
  if (need?.kind === "raise")
    return sentence`${half} · ${name(need.side ?? other(batting(view)))} raises`;
  if (view.phase === "place")
    return sentence`${half} · ${name(view.place?.side ?? batting(view))} places a kubb`;
  if (need?.kind === "punish")
    return sentence`${half} · ${name(need.side ?? other(batting(view)))} places a kubb`;
  const s = need?.setup;
  if (s?.kind === "toss")
    return s.of > 0
      ? sentence`${half} · ${up} inkasts, ${s.n} of ${s.of}`
      : sentence`${half} · ${up} inkasts`;
  if (s?.kingShot) return sentence`${half} · ${up}, at the king`;
  if (view.strikes === 2) return sentence`${half} · ${up}, one strike to go`;
  return sentence`${half} · ${up} at bat`;
}

// While a field kubb stands on the baseline (painted red, ballpark.ts): what the batter
// must know before the throw, or "".
export function firstLine(
  view: Record<string, any>,
  need: Record<string, any> | null,
) {
  const n = view.first?.length ?? 0;
  if (!n || need?.kind !== "throw" || need.setup?.kind === "toss") return "";
  return n === 1
    ? phrase("Hit the red kubb first")
    : phrase("Hit the red kubbs first");
}

// The lag, once its winner has chosen: who won it and what they took.
export const lagSays = (
  chooser: string,
  view: Record<string, any>,
  name: (...args: any[]) => any,
) =>
  chooser
    ? sentence`${name(chooser)} won the lag and bats ${chooser === view.away ? phrase("first") : phrase("last")}`
    : sentence`${name(view.away)} bats first`;

// ---------- what just happened, said big ----------

const WHY = wordTable({
  king: "Missed the king",
  illegal: "Not a legal throw",
  base: "Clear the field kubbs first. The base stands again",
});

// Why a base that fell is stood up again, and no run scores: "order", the field kubbs
// are down but the baton struck the base before the last of them.
const RETURNED = {
  order: wordTable({
    word: "No run",
    sub: "The baton hit the base before the last field kubb. It stands again",
  }),
};

// One event of a throw as { word, sub, tone, ms, cheer? }, or null for one that is not
// said. `events` is all of the throw's; the pitch has already shown it, so each is short.
export function flash(
  event: Record<string, any>,
  view: Record<string, any>,
  name: (...args: any[]) => any,
) {
  const events = view.events ?? [];
  const has = (kind: string) =>
    events.some((e: Record<string, any>) => e.kind === kind);
  const half = events.find((e: Record<string, any>) => e.kind === "half");
  switch (event.kind) {
    case "run": {
      const inning = half?.runs ?? inningRuns(view, event.side);
      const n = event.count ?? 1;
      return {
        word:
          n === 1 && language.code === "en"
            ? phrase("Run!")
            : sentence`${localize("baseball.runs", { count: n })}!`,
        sub:
          inning > n
            ? sentence`+${n} · ${inning} this inning`
            : `${name(event.side)} +${n}`,
        tone: "good",
        ms: n > 1 ? 1500 : 1200,
        cheer: true,
      };
    }
    case "king":
      return {
        word: phrase("King!"),
        sub: event.rebound
          ? phrase("On the rebound · +1 run · +1 king")
          : phrase("+1 run · +1 king"),
        tone: "good",
        ms: event.rebound ? 2000 : 1700,
        cheer: true,
      };
    // the king down before its time: the run and the king go to the other side
    case "early":
      return {
        word: phrase("Early king"),
        sub: sentence`${name(event.to ?? other(event.side))} gets a run and a king`,
        tone: "bad",
        ms: 2400,
      };
    case "strike":
      return {
        word: sentence`Strike ${event.n}`,
        sub:
          WHY[event.why] ??
          (event.n >= 3
            ? phrase("Side retired")
            : half
              ? null // the last baton of it: the half's own word says so
              : event.n === 2
                ? phrase("One more ends the half")
                : phrase("Two left")),
        tone: "bad",
        // a reason takes longer to read
        ms: WHY[event.why] ? 1900 : 1100,
      };
    case "returned": {
      const why = (RETURNED as Record<string, any>)[event.why];
      // with a strike, the strike says it, unless this one has its own reason
      if (!why && has("strike")) return null;
      return {
        word: why?.word ?? phrase("Too soon"),
        sub:
          why?.sub ??
          phrase("Clear the field kubbs first. The base stands again"),
        tone: "note",
        ms: why ? 2400 : 1900,
      };
    }
    case "refill":
      return {
        word: phrase("Six more"),
        sub: phrase("The last inning never runs dry"),
        tone: "note",
        ms: 1300,
      };
    case "half":
      return event.why === "walkoff"
        ? {
            word: phrase("Walk-off!"),
            sub: sentence`${name(event.side)} wins it in the last inning`,
            tone: "good",
            ms: 2200,
            cheer: true,
          }
        : null;
    case "throwoff": {
      if (event.result) {
        const hit = event.result === "hit";
        return {
          word: hit ? phrase("Hit!") : phrase("Miss"),
          sub: throwoffSays(event, view, name),
          tone: hit ? "good" : "bad",
          ms: 1600,
          cheer: hit,
        };
      }
      return event.round > 1
        ? {
            word: sentence`Round ${event.round}`,
            sub: phrase("All square. One baton each again"),
            tone: "note",
            ms: 1500,
          }
        : null;
    }
    default:
      return null;
  }
}

function throwoffSays(
  event: Record<string, any>,
  view: Record<string, any>,
  name: (...args: any[]) => any,
) {
  const last = event.side !== view.away;
  if (!last)
    return event.result === "hit"
      ? sentence`${name(homeOf(view))} needs one to stay in it`
      : sentence`${name(homeOf(view))} can win it with a hit`;
  return (view.events ?? []).some(
    (e: Record<string, any>) => e.kind === "final",
  )
    ? phrase("That settles it")
    : phrase("Still tied");
}

export function inningRuns(
  view: Record<string, any>,
  side: string | undefined,
) {
  const all = view.line?.[side!]?.innings ?? [];
  for (let i = all.length - 1; i >= 0; i--) if (all[i] != null) return all[i];
  return 0;
}

// ---------- between halves ----------

// The card's words when a half is over and the game goes on, or null: { eyebrow, title,
// rows: [{ mark, tone, text }], go }. tone: "run" | "wood" | "next" | "note".
// The view is already the next half's; `next` is how many kubbs its batter inkasts.
export function halfCard(
  event: { kind: string; runs: number; side: string; why: string },
  view: Record<string, any>,
  need: Record<string, any>,
  name: (...args: any[]) => any,
) {
  const events = view.events ?? [];
  if (events.some((e: Record<string, any>) => e.kind === "final")) return null;
  const tied = events.some((e: Record<string, any>) => e.kind === "throwoff");
  const n = inningsOf(view);
  const early = events.find((e: Record<string, any>) => e.kind === "early");
  // field kubbs left standing: the side that defended places them next, then throws
  const left = view.phase === "place" ? (view.place?.left ?? 0) : 0;
  const bottom = event.side !== view.away;
  // the half just played: the bottom of an inning is over when the next one's top is on
  const inning = bottom && !tied ? view.inning - 1 : view.inning;
  const who = name(event.side);
  const nextUp = name(batting(view));
  const s = need?.setup;
  const inkast = s?.kind === "toss" ? (s.of ?? 0) : 0;
  const rows = [
    {
      mark: String(event.runs),
      tone: event.runs ? "run" : "wood",
      text: event.runs
        ? sentence`${cap(many(event.runs, "run"))} for ${within(who)} this half.`
        : sentence`No runs for ${within(who)} this half.`,
    },
  ];
  if (early) {
    const to = early.to ?? other(early.side);
    rows.push({
      mark: "K",
      tone: "run",
      text: sentence`The king fell before its time: ${within(name(to))} gets a run and a king, and the pitch stands again.`,
    });
  }
  if (tied) {
    rows.push({
      mark: "1",
      tone: "next",
      text: sentence`Runs and kings are level. One baton each at the other baseline, ${within(name(view.away))} first. A hit beats a miss.`,
    });
    return {
      eyebrow: sentence`Tied after ${count(n)}`,
      title: phrase("Throw-off"),
      rows,
      go: phrase("Throw-off"),
      long: true,
    };
  }
  if (left)
    rows.push({
      mark: String(left),
      tone: "next",
      text:
        left === 1
          ? sentence`One field kubb was left standing. ${nextUp} places it on the baseline, then bats.`
          : sentence`${cap(count(left))} field kubbs were left standing. ${nextUp} places them on the baseline, then bats.`,
    });
  else
    rows.push({
      mark: inkast ? String(inkast) : "0",
      tone: "next",
      text: inkast
        ? sentence`${nextUp} inkasts ${many(inkast, "kubb")}, then bats.`
        : sentence`Nothing to inkast. ${nextUp} bats right away.`,
    });
  if (
    view.unlimited &&
    !bottom === (view.half === "bottom") &&
    view.inning === n
  )
    rows.push({
      mark: String(n),
      tone: "note",
      text:
        view.half === "top"
          ? phrase(
              "The last inning never runs dry: batons keep coming until three strikes.",
            )
          : needs(view, name),
    });
  return {
    eyebrow: early
      ? phrase("Early king")
      : {
          strikes: phrase("Three strikes"),
          batons: phrase("Six batons thrown"),
          king: phrase("The king fell too soon"),
          early: phrase("Early king"),
        }[event.why],
    title: sentence`${bottom ? phrase("End") : phrase("Middle")} of the ${ordinal(inning)}`,
    rows,
    go: sentence`${view.half === "bottom" ? phrase("Bottom") : phrase("Top")} of the ${ordinal(view.inning)}`,
    // a half with nothing to read is over sooner
    long: event.runs > 0 || left > 0 || !!early || view.inning === n,
  };
}

// What home needs in the bottom of the last inning.
function needs(view: Record<string, any>, name: (...args: any[]) => any) {
  const h = homeOf(view);
  const behind = (view.line?.[view.away]?.R ?? 0) - (view.line?.[h]?.R ?? 0);
  return behind > 0
    ? sentence`${name(h)} needs ${count(behind)} to tie and ${count(behind + 1)} to win. No limit on batons.`
    : sentence`Tied. The next run wins it for ${within(name(h))}. No limit on batons.`;
}

// ---------- the end ----------

export function finish(
  need: Record<string, any>,
  view: Record<string, any>,
  name: (...args: any[]) => any,
  me: any = null,
) {
  const final = (view.events ?? []).find(
    (e: Record<string, any>) => e.kind === "final",
  );
  const w = need?.winner;
  const won =
    final?.winner ??
    (typeof w === "string" ? w : w?.winner) ??
    ((view.line?.A?.R ?? 0) >= (view.line?.B?.R ?? 0) ? "A" : "B");
  const lost = other(won);
  const how = view.how ?? final?.how ?? null;
  const [r, l] = [view.line?.[won]?.R ?? 0, view.line?.[lost]?.R ?? 0];
  const n = inningsOf(view);
  const who = won === me ? phrase("You win") : sentence`${name(won)} wins`;
  // (one of a side of several gave up for all of it)
  const side = name(lost) === phrase("Your side");
  if (how === "resigned")
    return {
      won,
      title: who,
      line: sentence`${lost === me && !side ? phrase("You") : name(lost)} resigned in the ${ordinal(view.inning)}.`,
    };
  if (how === "throwoff")
    return {
      won,
      title: sentence`${who} the throw-off`,
      line: sentence`Tied ${r} to ${l} after ${count(n)}, and level on kings. Settled in round ${view.throwoff?.round ?? 1}.`,
    };
  // tied on runs: the most kings wins
  if (how === "kings") {
    const [k, j] = [view.line?.[won]?.K ?? 0, view.line?.[lost]?.K ?? 0];
    return {
      won,
      title: sentence`${who} on kings`,
      line: sentence`Tied ${r} to ${l} after ${count(n)}. ${cap(many(k, "king"))} to ${count(j)} settles it.`,
    };
  }
  const title = sentence`${who} ${r} to ${l}`;
  if (how === "walkoff")
    return {
      won,
      title,
      line: sentence`A walk-off in the bottom of the ${ordinal(n)}.`,
    };
  // (not by home's empty cell: an early king's run fills it)
  const skipped = view.half === "top";
  return {
    won,
    title,
    line: skipped
      ? sentence`Home led after the top of the ${ordinal(n)}, so the bottom was not needed.`
      : sentence`${cap(count(n))} full innings.`,
  };
}
