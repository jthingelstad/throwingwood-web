// One isolated process for the warm-install test. Give the actual API and pitch
// their generated JSON in memory, without rebuilding the client or editing files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { createHmac } from "node:crypto";
import { apiCatalog } from "../../tools/emotes-catalog.mjs";
import { pitchEmotes } from "../../tools/pitch-emotes.mjs";
import { badgesOver, engineServed } from "../../tools/badges-list.mjs";

const { catalog, id, badge } = JSON.parse(readFileSync(0, "utf8"));
const over = badgesOver();
over.badges.push({
  id: badge,
  name: "Local maker",
  words: "Make a pitch.",
  kind: "count",
  count: "pitchesMade",
  family: "together",
  levels: { beginner: 1 },
});
const maps = new Map(
  [
    ["backend/api/emotes.json", apiCatalog(catalog)],
    ["backend/pitch-server/emotes.json", pitchEmotes(catalog)],
    ["src/badges/badges-over.json", over],
  ].map(([path, data]) => [
    new URL("../../" + path, import.meta.url).href,
    JSON.stringify(data),
  ]),
);
registerHooks({
  load(url, context, next) {
    if (maps.has(url))
      return { format: "json", shortCircuit: true, source: maps.get(url) };
    return next(url, context);
  },
});

const { memoryAccountsStore } =
  await import("../../backend/api/accounts-store.mjs");
const { createEmotes } = await import("../../backend/api/emotes.mjs");
const { createBadges } = await import("../../backend/api/badges.mjs");
const { Harness } = await import("../pitch-server/harness.mjs");
const { CARD, signCard } = await import("../../backend/pitch-server/card.mjs");
const store = memoryAccountsStore();
const shop = () => createEmotes({ store, chipsOn: () => true });
const player = "AnnaAccount00001";
const pk = "acct#" + player;
const price = (await shop().mine(player)).prices.club;
await store.put({ pk, sk: "chips", balance: price + 7, rev: 1 });
const before = await shop().cardBits(player);
assert.equal((await shop().buy(player, id)).bought, true);
assert.equal((await shop().buy(player, id)).bought, false);
await shop().setFav(player, [id]);
const mine = await shop().mine(player);
assert.equal(mine.balance, 7);
assert.deepEqual(mine.fav, [id]);
assert.ok(mine.owned.includes(id));
const after = await shop().cardBits(player);
assert.notEqual(before, after);

const key = "local-fixture";
const h = new Harness({ options: { cardKey: key } });
function join(conn, name, acct, e, role = "player") {
  const iat = Math.floor(h.now / 1000);
  const card = signCard(
    { acct, name: "Brave Birch", king: "snow", iat, exp: iat + CARD.ttl, e },
    key,
    (k, text) => createHmac("sha256", k).update(text).digest(),
  );
  h.join(conn, name, { rev: 3, emotes: 1, role, card });
}
join("a", "anna", player, after);
join("b", "bert", "BertAccount00002", before);
join("o", "olga", "OlgaAccount00003", after, "observer");
h.join("c", "carl", { rev: 3, emotes: 1, role: "observer" });
for (const c of ["a", "b", "c"]) h.take(c);
h.send("b", { t: "emote", id }, { dt: 2500 });
assert.ok(h.take("b").some((f) => f.code === "not-owned"));
assert.ok(!h.take("c").some((f) => f.t === "emote"));
h.send("a", { t: "emote", id }, { dt: 2500 });
assert.ok(h.take("c").some((f) => f.t === "emote" && f.id === id));
h.send("o", { t: "emote", id }, { dt: 2500 });
assert.ok(h.take("a").some((f) => f.t === "emote" && f.id === id));
const awards = createBadges({
  store,
  pitches: null,
  runBadges: async () => ({ ok: true, counts: [] }),
});
await store.put({ pk, sk: "made#aaaaaaaaaa", at: Date.now() });
await awards.settle(player);
const earned = await store.get(pk, "badge#" + badge);
assert.equal(earned.level, "beginner");
console.log(
  JSON.stringify({
    mine,
    badges: await engineServed(over),
    level: earned.level,
  }),
);
