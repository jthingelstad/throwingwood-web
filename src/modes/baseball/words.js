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

export const halfName = (view) =>
  `${view.half === "bottom" ? "Bottom" : "Top"} ${ordinal(view.inning)}`;

// A game in a few words, for the list of games: "Bottom of the 4th, 3 to 3", the player's
// own side (A against the computer) first.
export function brief(view) {
  if (!view) return null;
  const runs = `${view.line?.A?.R ?? 0} to ${view.line?.B?.R ?? 0}`;
  if (view.phase === "lag" || view.phase === "choose") return "The lag";
  if (view.phase === "throwoff") return `Throw-off, ${runs}`;
  if (view.phase === "over") return `Final, ${runs}`;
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

// ---------- what just happened, said big ----------

const WHY = {
  king: "Missed the king",
  illegal: "Not a legal throw",
  early: "The king fell too soon. It all stands again",
  base: "Clear the field kubbs first. The base stands again",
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
        word: n > 1 ? `${n} runs!` : "Run!",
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
        sub: "+1 run · +1 king",
        tone: "good",
        ms: 1700,
        cheer: true,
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
    case "returned":
      // with a strike, the strike says it
      if (has("strike")) return null;
      return {
        word: "Too soon",
        sub: "Clear the field kubbs first. The base stands again",
        tone: "note",
        ms: 1900,
      };
    case "refill":
      return {
        word: "Six more",
        sub: "The ninth never runs dry",
        tone: "note",
        ms: 1300,
      };
    case "half":
      return event.why === "walkoff"
        ? {
            word: "Walk-off!",
            sub: `${name(event.side)} wins it in the ninth`,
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
  if (tied) {
    rows.push({
      mark: "1",
      tone: "next",
      text: `One baton each at the other baseline, ${name(view.away)} first. A hit beats a miss.`,
    });
    return {
      eyebrow: "Tied after nine",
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
    view.inning === 9
  )
    rows.push({
      mark: "9",
      tone: "note",
      text:
        view.half === "top"
          ? "The ninth never runs dry: batons keep coming until three strikes."
          : needs(view, name),
    });
  return {
    eyebrow: {
      strikes: "Three strikes",
      batons: "Six batons thrown",
      king: "The king fell too soon",
    }[event.why],
    title: `${bottom ? "End" : "Middle"} of the ${ordinal(inning)}`,
    rows,
    go: `${view.half === "bottom" ? "Bottom" : "Top"} of the ${ordinal(view.inning)}`,
    // a half with nothing to read is over sooner
    long: event.runs > 0 || joined > 0 || view.inning === 9,
  };
}

// What home needs in the bottom of the ninth.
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
      line: `Tied ${r} to ${l} after nine. Settled in round ${view.throwoff?.round ?? 1}.`,
    };
  const title = `${who} ${r} to ${l}`;
  if (how === "walkoff")
    return { won, title, line: "A walk-off in the bottom of the ninth." };
  const skipped = view.line?.[homeOf(view)]?.innings?.[8] == null;
  return {
    won,
    title,
    line: skipped
      ? "Home led after the top of the ninth, so the bottom was not needed."
      : "Nine full innings.",
  };
}
