#!/usr/bin/env node
// The abuse run (tools/abuse/README.md): whole games in every mode, played in real
// browsers against this machine's servers, with trouble on the way.
import fs from "node:fs";
import { rng, startWorld } from "./world.mjs";
import { GAMES, playGame, TROUBLE, WHOLE } from "./game.mjs";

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
  return { seed, game, shared, trouble, speed };
}

const SOLO_ONLY = new Set([]);
const PITCH_ONLY = new Set(["delay", "double", "doubleDown", "drop"]);
const all = [...Object.keys(TROUBLE), ...Object.keys(WHOLE)];
const games = list(arg("game"), Object.keys(GAMES));
const wheres = list(arg("where"), ["solo", "pitch"]);
const kinds = arg("trouble") ? list(arg("trouble"), all) : [];
const most = Number(arg("most", kinds.length > 1 ? 3 : 1));

const specs = (function* () {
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
const old = kinds.some((k) => k === "old" || k === "upgrade")
  ? arg("old", null)
  : null;
if (kinds.some((k) => k === "old" || k === "upgrade") && !old)
  throw new Error("--old=<commit> names the older build");
const world = await startWorld({ build: !arg("no-build"), old });
let played = 0;
let broke = 0;
const worker = async () => {
  for (const spec of specs) {
    if (Date.now() > until) return;
    const t = spec.trouble
      .map((x) => `${x.who}:${x.kind}${x.at ? `@${x.at}` : ""}`)
      .join(" ");
    const res = await playGame(world, spec, {
      out: OUT,
      onLog: arg("watch") ? (l) => console.log(l) : null,
    });
    played++;
    if (!res.ok) broke++;
    fs.appendFileSync(book, JSON.stringify({ at: Date.now(), ...res }) + "\n");
    console.log(
      `${res.ok ? "ok  " : "FAIL"} ${spec.game} ${spec.shared ? "pitch" : "solo"} seed ${spec.seed} [${t}] ${res.actions} actions ${(res.ms / 1000).toFixed(0)} s ${res.ended} ${res.problems.map((x) => `\n       ${x.kind}: ${x.text.slice(0, 260)}`).join("")}`,
    );
  }
};
try {
  await Promise.all(Array.from({ length: lanes }, worker));
} finally {
  console.log(`${played} games, ${broke} with something wrong`);
  await Promise.race([world.close(), new Promise((r) => setTimeout(r, 5000))]);
}
process.exit(0);
