#!/usr/bin/env node
// The abuse run (tools/abuse/README.md): whole games in every mode, played in real
// browsers against this machine's servers, with trouble on the way.
import fs from "node:fs";
import { rng, startWorld } from "./world.mjs";
import { GAMES, playGame, serverError, TROUBLE, WHOLE } from "./game.mjs";

const arg = (k, d = null) => {
  const x = process.argv.find((a) => a.startsWith(`--${k}=`));
  return x ? x.slice(k.length + 3) : process.argv.includes(`--${k}`) ? true : d;
};
const list = (x, all) => (!x || x === "all" ? all : String(x).split(","));

const OUT = arg("out", "build/abuse");
const speed = Number(arg("speed", 6));
const lanes = Math.min(2, Number(arg("at-once", 1)));
const until = Date.now() + Number(arg("minutes", 1e6)) * 60e3;
const count = Number(arg("count", 1));
const first = Number(arg("seed", 1));

// The spec a seed stands for: `kinds` the trouble to draw from, `most` how much of it.
function specOf(seed, { game, shared, kinds, most }) {
  const r = rng(seed ^ 0x5bd1e995);
  const g = GAMES[game];
  const trouble = [];
  const n = kinds.length ? (most > 1 ? r.int(1, most) : 1) : 0;
  for (let i = 0; i < n; i++) {
    const kind = r.pick(kinds);
    const who = shared ? r.pick(["A", "B"]) : "A";
    if (trouble.some((t) => t.who === who && t.kind === kind)) continue;
    trouble.push(
      WHOLE[kind]
        ? { who, kind }
        : {
            who,
            kind,
            at: r.int(
              1,
              Math.round(g.length * (kind === "resign" ? 0.6 : 0.5)),
            ),
            after: r.int(0, 2500),
          },
    );
    // the newer build comes with a page loaded again
    if (kind === "upgrade")
      trouble.push({
        who,
        kind: "reload",
        at: r.int(2, Math.round(g.length / 2)),
        after: r.int(0, 2500),
      });
  }
  // how well they throw: mostly well, or a whole game takes ten minutes; in Baseball less
  // well, since the last inning has no end while the batter goes on hitting
  return {
    seed,
    game,
    shared,
    trouble,
    speed,
    skill: (game === "baseball" ? 3 : 1) + r() * 1.5,
  };
}

const SOLO_ONLY = new Set([]);
const PITCH_ONLY = new Set(["delay", "double", "doubleDown", "drop"]);
const all = [...Object.keys(TROUBLE), ...Object.keys(WHOLE)];
const games = list(arg("game"), Object.keys(GAMES));
const wheres = list(arg("where"), ["solo", "pitch"]);
const kinds = arg("trouble") ? list(arg("trouble"), all) : [];
const most = Number(arg("most", kinds.length > 1 ? 3 : 1));

// games played before, again: a games.jsonl, or one spec to a line; each game once
const again = arg("from")
  ? [
      ...new Map(
        fs
          .readFileSync(arg("from"), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
          .map((x) => x.spec ?? x)
          // (without what the first run marked on it: begun, met)
          .map((x) => ({
            ...x,
            trouble: x.trouble.map(({ who, kind, at, after }) => ({
              who,
              kind,
              at,
              after,
            })),
          }))
          .map((x) => [
            JSON.stringify([x.game, x.shared, x.seed, x.trouble]),
            x,
          ]),
      ).values(),
    ]
  : null;

const specs = (function* () {
  if (again) return yield* again;
  for (let i = 0; i < count; i++)
    for (const game of games)
      for (const where of wheres) {
        const shared = where === "pitch";
        if (shared && GAMES[game].solo) continue;
        const mine = kinds.filter(
          (k) => !(shared ? SOLO_ONLY : PITCH_ONLY).has(k),
        );
        if (kinds.length && !mine.length) continue;
        yield specOf(first + i, { game, shared, kinds: mine, most });
      }
})();

fs.mkdirSync(OUT, { recursive: true });
const book = `${OUT}/games.jsonl`;
const needsOld = (
  again?.flatMap((x) => x.trouble.map((t) => t.kind)) ?? kinds
).some((k) => k === "old" || k === "upgrade");
const old = needsOld ? arg("old", null) : null;
if (needsOld && !old) throw new Error("--old=<commit> names the older build");
let world = await startWorld({ build: !arg("no-build"), old });
// The local api lets one address sign in 20 times an hour, so new servers before that
// (every game's players are new anyway). One lane only: two share the world.
const SIGN_INS = 20;
// Errors the servers logged that no game took as its own.
let loose = 0;
const tellLoose = () => {
  for (const l of world.lines) {
    const text = l.told ? null : serverError(l);
    if (!text) continue;
    l.told = true;
    loose++;
    fs.appendFileSync(`${OUT}/server-errors.jsonl`, JSON.stringify(l) + "\n");
    console.log(`SERVER ${text.slice(0, 260)}`);
  }
};
let played = 0;
let broke = 0;
const worker = async () => {
  for (const spec of specs) {
    if (Date.now() > until) return;
    if (lanes === 1 && world.people() + (spec.shared ? 2 : 1) > SIGN_INS) {
      tellLoose();
      await world.close();
      world = await startWorld({ build: false, old });
    }
    const t = spec.trouble
      .map((x) => `${x.who}:${x.kind}${x.at ? `@${x.at}` : ""}`)
      .join(" ");
    const res = await playGame(world, spec, {
      out: OUT,
      onLog: arg("watch") ? (l) => console.log(l) : null,
    });
    if (res.problems.some((x) => /sign-in: 429/.test(x.text)))
      throw new Error(
        `${spec.game} seed ${spec.seed}: the api takes no more sign-ins`,
      );
    if (!world.site.browser.isConnected())
      throw new Error(
        `stopped at ${spec.game} seed ${spec.seed}: the browser is gone`,
      );
    played++;
    if (!res.ok) broke++;
    fs.appendFileSync(book, JSON.stringify({ at: Date.now(), ...res }) + "\n");
    console.log(
      `${res.ok ? "ok  " : "FAIL"}${res.known ? ` (${res.known})` : ""} ${spec.game} ${spec.shared ? "pitch" : "solo"} seed ${spec.seed} [${t}] ${res.actions} actions ${(res.ms / 1000).toFixed(0)} s ${res.ended} ${res.failed.map((x) => `\n       (${x.who}'s ${x.kind} did not happen: ${x.why})`).join("")}${res.problems.map((x) => `\n       ${x.kind}: ${x.text.slice(0, 260)}`).join("")}`,
    );
  }
};
try {
  await Promise.all(Array.from({ length: lanes }, worker));
} finally {
  tellLoose();
  console.log(
    `${played} games, ${broke} with something wrong${loose ? `, and ${loose} server errors of no one game` : ""}`,
  );
  await Promise.race([world.close(), new Promise((r) => setTimeout(r, 5000))]);
}
process.exit(0);
