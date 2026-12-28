// Backyards and Home in one call (backend/api/API.md "Backyards", "Home in one call"),
// over the memory table and the DynamoDB table on a fake.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./pitch-setup.mjs";

const both = (name, fn) => {
  for (const kind of ["memory", "dynamo"])
    test(`${kind}: ${name}`, () => fn(setup({ kind })));
};
const MINUTE = 60_000;
const player = async (s, email, name) => {
  const who = await s.signIn(email);
  const r = await s.call("PUT", "/account/card", {
    cookie: who.cookie,
    body: { name, king: "day", city: null },
  });
  assert.equal(r.status, 200, r.body);
  return who;
};
const home = async (s, who) => {
  const r = await s.call("GET", "/account/home", { cookie: who?.cookie });
  assert.equal(r.status, 200, r.body);
  return r.json;
};
const listed = async (s, who, query = "variant=any") =>
  (
    await s.call("GET", "/pitches/list", { cookie: who?.cookie, query })
  ).json.pitches.filter((p) => !p.house);
const hide = (s, who, hidden) =>
  s.call("PUT", "/account/backyard", { cookie: who.cookie, body: { hidden } });

both("a player has a Backyard, open while they are in the game", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  // not before a client that knows Backyards asks: an older one could not hide it
  assert.deepEqual(await listed(s, a), []);
  assert.equal(await s.store.get(`acct#${a.id}`, "backyard"), null);
  const { backyard } = await home(s, a);
  assert.deepEqual(
    [backyard.name, backyard.mode, backyard.backyard, backyard.here],
    ["Brave Birch", "open", true, true],
  );
  assert.deepEqual([backyard.mine, backyard.hidden], [true, false]);
  assert.match(backyard.tag, /^#/);
  assert.equal((await home(s, a)).backyard.code, backyard.code);
  const [row] = await listed(s);
  assert.deepEqual(
    [row.code, row.name, row.backyard, row.here],
    [backyard.code, "Brave Birch", true, true],
  );
  assert.ok(!JSON.stringify(row).includes(a.id));
  // gone a while after they leave, though its link still works and it never fades
  s.advance(11 * MINUTE);
  assert.deepEqual(await listed(s), []);
  s.advance(400 * 24 * 60 * MINUTE);
  const later = (await s.call("GET", `/pitch/${backyard.code}`)).json.pitch;
  assert.deepEqual([later.faded, later.here], [null, false]);
  assert.equal((await s.record(backyard.code)).json.pitch.open, true);
});

both("reading the list keeps the reader's own Backyard open", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const { code } = (await home(s, a)).backyard;
  for (let i = 0; i < 4; i++) {
    s.advance(6 * MINUTE);
    const [mine] = await listed(s, a);
    assert.deepEqual([mine.code, mine.mine], [code, true]);
  }
  assert.equal((await listed(s)).length, 1);
});

both("the list opens a Backyard again whose row has gone", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const { code } = (await home(s, a)).backyard;
  s.advance(13 * 60 * MINUTE);
  await s.store.del("list#open", `pitch#${code}`);
  await listed(s, a);
  assert.deepEqual(
    (await listed(s)).map((p) => p.code),
    [code],
  );
});

both(
  "hidden, it is on no list of those who played there or follow it",
  async (s) => {
    const a = await player(s, "a@example.com", "Brave Birch");
    const b = await player(s, "b@example.com", "Quiet Oak");
    const { code } = (await home(s, a)).backyard;
    const at = s.now();
    await s.store.put({ pk: `acct#${b.id}`, sk: `played#${code}`, at });
    await s.store.put({ pk: `acct#${b.id}`, sk: `watch#${code}`, at });
    const get = async (path) =>
      (await s.call("GET", path, { cookie: b.cookie, query: "variant=any" }))
        .json;
    const lists = async () => [
      (await listed(s, b)).some((p) => p.code === code),
      (await get("/account/pitches")).pitches.some((p) => p.code === code),
      (await get("/account/watch")).watching.some((p) => p.code === code),
    ];
    assert.deepEqual(await lists(), [true, true, true]);
    await hide(s, a, true);
    assert.deepEqual(await lists(), [false, false, false]);
    // its own player still sees it
    assert.equal((await listed(s, a))[0].code, code);
  },
);

both("a profile's pitches leave Backyards out", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const b = await player(s, "b@example.com", "Quiet Oak");
  const { code } = (await home(s, a)).backyard;
  const at = s.now();
  await s.store.put({ pk: `acct#${b.id}`, sk: `played#${code}`, at });
  await s.store.put({ pk: `pitch#${code}`, sk: `player#${b.id}`, games: 9 });
  const { tag } = (await home(s, b)).backyard;
  const place = (await s.call("GET", `/tag/${tag.slice(1)}`)).json;
  assert.equal(place.kind, "pitch");
  const mine = (await home(s, b)).account.tag;
  const { player: shown } = (
    await s.call("GET", `/tag/${mine.slice(1)}`, { query: "variant=any" })
  ).json;
  assert.deepEqual(
    [shown.pitches, shown.pitchList, shown.pitchesTotal],
    [[], [], 0],
  );
});

both("a hidden Backyard is on no list and no profile", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const { code } = (await home(s, a)).backyard;
  const { tag } = (await home(s, a)).account;
  const shown = async () =>
    (await s.call("GET", `/tag/${tag.slice(1)}`, { query: "variant=any" })).json
      .player.backyard;
  assert.equal((await shown()).code, code);
  const r = await hide(s, a, true);
  assert.deepEqual([r.status, r.json.backyard.hidden], [200, true]);
  assert.deepEqual(await listed(s), []);
  assert.equal(await shown(), undefined);
  // it stays hidden when they come back, and its link still works
  s.advance(5 * MINUTE);
  assert.equal((await home(s, a)).backyard.hidden, true);
  assert.deepEqual(await listed(s), []);
  assert.equal((await s.call("GET", `/pitch/${code}`)).status, 200);
  await hide(s, a, false);
  assert.equal((await listed(s)).length, 1);
  const bad = await s.call("PUT", "/account/backyard", {
    cookie: a.cookie,
    body: { hidden: "yes" },
  });
  assert.equal(bad.status, 400);
});

both("it takes the player's new name, and cannot be pulled up", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const { code } = (await home(s, a)).backyard;
  const again = await s.call("PUT", "/account/card", {
    cookie: a.cookie,
    body: { name: "Quiet Oak", king: "day", city: null },
  });
  assert.equal(again.status, 200, again.body);
  assert.equal((await listed(s))[0].name, "Quiet Oak");
  const gone = await s.call("DELETE", `/pitch/${code}`, { cookie: a.cookie });
  assert.deepEqual([gone.status, gone.json.error], [409, "fixed"]);
  assert.equal((await home(s, a)).backyard.code, code);
});

both("it closes with a sign-out and goes with the account", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const { code } = (await home(s, a)).backyard;
  const copy = await s.call("GET", "/account/export", { cookie: a.cookie });
  assert.equal(copy.json.backyard.code, code);
  await s.call("POST", "/account/signout", { cookie: a.cookie, body: {} });
  assert.deepEqual(await listed(s), []);
  const b = await s.signIn("a@example.com");
  assert.equal((await home(s, b)).backyard.code, code);
  const left = await s.call("DELETE", "/account", { cookie: b.cookie });
  assert.equal(left.status, 204, left.body);
  assert.deepEqual(await listed(s), []);
  const row = await s.store.get(`pitch#${code}`, "place");
  assert.deepEqual([row.name, row.maker ?? null], [null, null]);
  assert.ok(!JSON.stringify(row).includes("Brave Birch"));
});

both("Home's parts are what their own calls answer", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  await s.make(a.cookie, { mode: "open" });
  const all = await home(s, a);
  const own = async (path, query = "") =>
    (await s.call("GET", path, { cookie: a.cookie, query })).json;
  const me = await own("/account");
  assert.deepEqual([all.account, all.here], [me.account, me.here]);
  assert.deepEqual(all.modes, await own("/modes"));
  assert.deepEqual(
    all.pitches,
    (await own("/account/pitches", "variant=any")).pitches,
  );
  assert.deepEqual(all.games.kubb, await own("/account/games"));
});

both("signed out, Home is the modes alone", async (s) => {
  const all = await home(s, null);
  assert.deepEqual(Object.keys(all).sort(), ["account", "modes"]);
  assert.equal(all.account, null);
});

both("a player with no card yet has no Backyard", async (s) => {
  const a = await s.signIn("a@example.com");
  assert.equal((await home(s, a)).backyard, null);
  assert.equal((await hide(s, a, true)).json.error, "no-card");
});

both("a match that is not there yet pays nothing yet", async (s) => {
  const a = await player(s, "a@example.com", "Brave Birch");
  const ask = (body) =>
    s.call("POST", "/account/games/match", { cookie: a.cookie, body });
  const none = await ask({ variant: "baseball", pitch: "abcdefgh", n: 1 });
  assert.deepEqual([none.status, none.json], [200, { game: null }]);
  assert.equal((await ask({ variant: "baseball" })).status, 400);
  assert.equal((await ask({ variant: "nope", id: "x" })).status, 400);
});
