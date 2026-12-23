import { language } from "../../game/language.js";
import { localize } from "../../game/messages.js";
// Every word Baseball Kubb says, from the Baseball view (docs/MODES.md, `view`), the need
// and the two sides' names. Pure: tests/modes/baseball-words.test.mjs.
const COUNT = [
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
];
export const other = (side) => (side === "A" ? "B" : "A");
export const homeOf = (view) => other(view.away);
export const count = (n) => COUNT[n] ?? String(n);
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const many = (n, one, more = `${one}s`) =>
  `${count(n)} ${n === 1 ? one : more}`;
export const ordinal = (n) =>
  `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

// The side at bat: away in the top, home in the bottom, and in a throw-off away until it
// has thrown.
export function batting(view) {
  if (view.phase === "throwoff" && view.throwoff)
    return view.throwoff[view.away] == null ? view.away : homeOf(view);
  return view.half === "bottom" ? homeOf(view) : view.away;
}

// How many innings the game has: the engine's word, six since Andy Terveer's rules.
export const inningsOf = (view) =>
  view?.innings ??
  (Math.max(
    view?.line?.A?.innings?.length ?? 0,
    view?.line?.B?.innings?.length ?? 0,
  ) ||
    6);
// The last inning has rules of its own: no limit on batons, and home's walk-off.
export const lastInning = (view) => (view?.inning ?? 0) >= inningsOf(view);

export const halfName = (view) =>
  `${view.half === "bottom" ? "Bottom" : "Top"} ${ordinal(view.inning)}`;

// A game in a few words, for the list of games: "Bottom of the 4th, 3 to 3", the player's
// own side (A against the computer) first.
export function brief(view) {
  if (!view) return null;
  const runs = `${view.line?.A?.R ?? 0} to ${view.line?.B?.R ?? 0}`;
  if (view.phase === "lag" || view.phase === "choose") return "The lag";
  if (view.phase === "throwoff") return `Throw-off, ${runs}`;
  if (view.phase === "over")
    return localize("baseball.final", {
      a: view.line?.A?.R ?? 0,
      b: view.line?.B?.R ?? 0,
    });
  return `${view.half === "bottom" ? "Bottom" : "Top"} of the ${ordinal(view.inning)}, ${runs}`;
}

// The line under the score: the half and who does what.
export function status(view, need, name) {
  if (view.phase === "lag") return "The lag · closest to the king wins it";
  if (view.phase === "choose")
    return `${name(view.chooser ?? "A")} won the lag`;
  if (view.phase === "over") return "Final";
  const up = name(batting(view));
  if (view.phase === "throwoff")
    return `Throw-off, round ${view.throwoff?.round ?? 1} · ${up}`;
  const half = halfName(view);
  if (need?.kind === "raise")
    return `${half} · ${name(need.side ?? other(batting(view)))} raises`;
  if (need?.kind === "punish")
    return `${half} · ${name(need.side ?? other(batting(view)))} places a kubb`;
  const s = need?.setup;
  if (s?.kind === "toss")
    return s.of > 0
      ? `${half} · ${up} inkasts, ${s.n} of ${s.of}`
      : `${half} · ${up} inkasts`;
  if (s?.kingShot) return `${half} · ${up}, at the king`;
  if (view.strikes === 2) return `${half} · ${up}, one strike to go`;
  return `${half} · ${up} at bat`;
}

// The lag, once its winner has chosen: who won it and what they took.
export const lagSays = (chooser, view, name) =>
  chooser
    ? `${name(chooser)} won the lag and bats ${chooser === view.away ? "first" : "last"}`
    : `${name(view.away)} bats first`;

// ---------- what just happened, said big ----------

const WHY = {
  king: "Missed the king",
  illegal: "Not a legal throw",
  base: "Clear the field kubbs first. The base stands again",
};

// Why a base that fell is stood up again, and no run scores: "order", the field kubbs
// are down but the baton struck the base before the last of them.
const RETURNED = {
  order: {
    word: "No run",
    sub: "The baton hit the base before the last field kubb. It stands again",
  },
};

// One event of a throw as { word, sub, tone, ms, cheer? }, or null for one that is not
// said. `events` is all of the throw's; the pitch has already shown it, so each is short.
export function flash(event, view, name) {
  const events = view.events ?? [];
  const has = (kind) => events.some((e) => e.kind === kind);
  const half = events.find((e) => e.kind === "half");
  switch (event.kind) {
    case "run": {
      const inning = half?.runs ?? inningRuns(view, event.side);
      const n = event.count ?? 1;
      return {
        word:
          n === 1 && language.code === "en"
            ? "Run!"
            : localize("baseball.runs", { count: n }) + "!",
        sub:
          inning > n
            ? `+${n} · ${inning} this inning`
            : `${name(event.side)} +${n}`,
        tone: "good",
        ms: n > 1 ? 1500 : 1200,
        cheer: true,
      };
    }
    case "king":
      return {
        word: "King!",
        sub: event.rebound
          ? "On the rebound · +1 run · +1 king"
          : "+1 run · +1 king",
        tone: "good",
        ms: event.rebound ? 2000 : 1700,
        cheer: true,
      };
    // the king down before its time: the run and the king go to the other side
    case "early":
      return {
        word: "Early king",
        sub: `${name(event.to ?? other(event.side))} gets a run and a king`,
        tone: "bad",
        ms: 2400,
      };
    case "strike":
      return {
        word: `Strike ${event.n}`,
        sub:
          WHY[event.why] ??
          (event.n >= 3
            ? "Side retired"
            : event.n === 2
              ? "One more ends the half"
              : "Two left"),
        tone: "bad",
        // a reason takes longer to read
        ms: WHY[event.why] ? 1900 : 1100,
      };
    case "returned": {
      const why = RETURNED[event.why];
      // with a strike, the strike says it, unless this one has its own reason
      if (!why && has("strike")) return null;
      return {
        word: why?.word ?? "Too soon",
        sub: why?.sub ?? "Clear the field kubbs first. The base stands again",
        tone: "note",
        ms: why ? 2400 : 1900,
      };
    }
    case "refill":
      return {
        word: "Six more",
        sub: "The last inning never runs dry",
        tone: "note",
        ms: 1300,
      };
    case "half":
      return event.why === "walkoff"
        ? {
            word: "Walk-off!",
            sub: `${name(event.side)} wins it in the last inning`,
            tone: "good",
            ms: 2200,
            cheer: true,
          }
        : null;
    case "throwoff": {
      if (event.result) {
        const hit = event.result === "hit";
        return {
          word: hit ? "Hit!" : "Miss",
          sub: throwoffSays(event, view, name),
          tone: hit ? "good" : "bad",
          ms: 1600,
          cheer: hit,
        };
      }
      return event.round > 1
        ? {
            word: `Round ${event.round}`,
            sub: "All square. One baton each again",
            tone: "note",
            ms: 1500,
          }
        : null;
    }
    default:
      return null;
  }
}

function throwoffSays(event, view, name) {
  const last = event.side !== view.away;
  if (!last)
    return event.result === "hit"
      ? `${name(homeOf(view))} needs one to stay in it`
      : `${name(homeOf(view))} can win it with a hit`;
  return (view.events ?? []).some((e) => e.kind === "final")
    ? "That settles it"
    : "Still tied";
}

export function inningRuns(view, side) {
  const all = view.line?.[side]?.innings ?? [];
  for (let i = all.length - 1; i >= 0; i--) if (all[i] != null) return all[i];
  return 0;
}

// ---------- between halves ----------

// The card's words when a half is over and the game goes on, or null: { eyebrow, title,
// rows: [{ mark, tone, text }], go }. tone: "run" | "wood" | "next" | "note".
// The view is already the next half's; `next` is how many kubbs its batter inkasts.
export function halfCard(event, view, need, name) {
  const events = view.events ?? [];
  if (events.some((e) => e.kind === "final")) return null;
  const tied = events.some((e) => e.kind === "throwoff");
  const n = inningsOf(view);
  const early = events.find((e) => e.kind === "early");
  const joined = events.find((e) => e.kind === "joined")?.kubbs?.length ?? 0;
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
        ? `${cap(many(event.runs, "run"))} for ${who} this half.`
        : `No runs for ${who} this half.`,
    },
  ];
  if (early) {
    const to = early.to ?? other(early.side);
    rows.push({
      mark: "K",
      tone: "run",
      text: `The king fell before its time: ${name(to)} gets a run and a king, and the pitch stands again.`,
    });
  }
  if (tied) {
    rows.push({
      mark: "1",
      tone: "next",
      text: `Runs and kings are level. One baton each at the other baseline, ${name(view.away)} first. A hit beats a miss.`,
    });
    return {
      eyebrow: `Tied after ${count(n)}`,
      title: "Throw-off",
      rows,
      go: "Throw-off",
      long: true,
    };
  }
  if (joined)
    rows.push({
      mark: String(joined),
      tone: "wood",
      text:
        joined === 1
          ? `One field kubb was left standing. It joins ${name(other(event.side))}’s baseline.`
          : `${cap(count(joined))} field kubbs were left standing. They join ${name(other(event.side))}’s baseline.`,
    });
  rows.push({
    mark: inkast ? String(inkast) : "0",
    tone: "next",
    text: inkast
      ? `${nextUp} inkasts ${many(inkast, "kubb")}, then bats.`
      : `Nothing to inkast. ${nextUp} bats right away.`,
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
          ? "The last inning never runs dry: batons keep coming until three strikes."
          : needs(view, name),
    });
  return {
    eyebrow: early
      ? "Early king"
      : {
          strikes: "Three strikes",
          batons: "Six batons thrown",
          king: "The king fell too soon",
          early: "Early king",
        }[event.why],
    title: `${bottom ? "End" : "Middle"} of the ${ordinal(inning)}`,
    rows,
    go: `${view.half === "bottom" ? "Bottom" : "Top"} of the ${ordinal(view.inning)}`,
    // a half with nothing to read is over sooner
    long: event.runs > 0 || joined > 0 || !!early || view.inning === n,
  };
}

// What home needs in the bottom of the last inning.
function needs(view, name) {
  const h = homeOf(view);
  const behind = (view.line?.[view.away]?.R ?? 0) - (view.line?.[h]?.R ?? 0);
  return behind > 0
    ? `${name(h)} needs ${count(behind)} to tie and ${count(behind + 1)} to win. No limit on batons.`
    : `Tied. The next run wins it for ${name(h)}. No limit on batons.`;
}

// ---------- the end ----------

export function finish(need, view, name, me = null) {
  const final = (view.events ?? []).find((e) => e.kind === "final");
  const w = need?.winner;
  const won =
    final?.winner ??
    (typeof w === "string" ? w : w?.winner) ??
    ((view.line?.A?.R ?? 0) >= (view.line?.B?.R ?? 0) ? "A" : "B");
  const lost = other(won);
  const how = view.how ?? final?.how ?? null;
  const [r, l] = [view.line?.[won]?.R ?? 0, view.line?.[lost]?.R ?? 0];
  const n = inningsOf(view);
  const who = won === me ? "You win" : `${name(won)} wins`;
  if (how === "resigned")
    return {
      won,
      title: who,
      line: `${lost === me ? "You" : name(lost)} resigned in the ${ordinal(view.inning)}.`,
    };
  if (how === "throwoff")
    return {
      won,
      title: `${who} the throw-off`,
      line: `Tied ${r} to ${l} after ${count(n)}, and level on kings. Settled in round ${view.throwoff?.round ?? 1}.`,
    };
  // tied on runs: the most kings wins
  if (how === "kings") {
    const [k, j] = [view.line?.[won]?.K ?? 0, view.line?.[lost]?.K ?? 0];
    return {
      won,
      title: `${who} on kings`,
      line: `Tied ${r} to ${l} after ${count(n)}. ${cap(many(k, "king"))} to ${count(j)} settles it.`,
    };
  }
  const title = `${who} ${r} to ${l}`;
  if (how === "walkoff")
    return {
      won,
      title,
      line: `A walk-off in the bottom of the ${ordinal(n)}.`,
    };
  const skipped = view.line?.[homeOf(view)]?.innings?.[n - 1] == null;
  return {
    won,
    title,
    line: skipped
      ? `Home led after the top of the ${ordinal(n)}, so the bottom was not needed.`
      : `${cap(count(n))} full innings.`,
  };
}
