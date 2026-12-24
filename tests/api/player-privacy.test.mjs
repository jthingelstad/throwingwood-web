// What a stranger is told of a player and a pitch (API.md "Pitches near me", "Who played
// here", "Tags" and "Pitches with a PIN"): how far a pitch is, roughly; the city a player
// chose to set; a last game only to people the player has played with; and who plays on a
// pitch with a PIN, and following it, only to those the pitch let in.
import test from "node:test";
import assert from "node:assert/strict";
import { roughKm } from "../../backend/api/social.mjs";
import { readCard } from "../../backend/pitch-server/card.mjs";
import { CARD_KEY, setup } from "./pitch-setup.mjs";

const DAY = 24 * 3600 * 1000;
const at = (lat, lon) => ({ lat, lon });
const CITY = {
  name: "Minneapolis",
  region: "Minnesota",
  country: "United States",
  lat: 45,
  lon: -93.3,
};

test("roughKm: tens of kilometres between squares, the same from anywhere in them", () => {
  assert.equal(roughKm([44.98, -93.26], [44.98, -93.26]), 10);
  assert.equal(roughKm([44.96, -93.26], [45.04, -93.34]), 10);
  const from = [44.5, -93.3];
  const seen = new Set();
  for (let lat = 4496; lat < 4505; lat++)
    for (let lon = -9334; lon < -9325; lon++)
      seen.add(roughKm(from, [lat / 100, lon / 100]));
  assert.deepEqual([...seen], [60]);
});

for (const kind of ["memory", "dynamo"]) {
  // a, b and c signed in with tags and cards; a and b have played on a's Open pitch
  async function played(opts) {
    const s = setup({ kind, ...opts });
    const who = {};
    for (const [k, name] of [
      ["a", "Brave Birch"],
      ["b", "Calm Cedar"],
      ["c", "Mighty Maple"],
    ]) {
      who[k] = await s.signIn(`${k}@example.com`);
      const card = await s.call("PUT", "/account/card", {
        cookie: who[k].cookie,
        body: { name, king: "day" },
      });
      assert.equal(card.status, 200);
      await s.store.edit(
        `acct#${who[k].id}`,
        "card",
        { set: { city: CITY } },
        { equals: { sk: "card" } },
      );
      who[k].tag = (await s.store.get(`acct#${who[k].id}`, "tag")).tag;
    }
    return { s, ...who };
  }
  const lobby = (s, code, accounts, k) =>
    s.push(
      "lobby",
      code,
      { people: Math.max(1, accounts.length), accounts },
      { k: `lobby:${k}` },
    );

  test(`${kind}: near me tells no pitch closer than its square, in both lists`, async () => {
    const { s, a, b } = await played();
    const make = async (point) =>
      (await s.make(a.cookie, { mode: "nearby", point })).json.pitch.code;
    const town = [await make(at(44.98, -93.26)), await make(at(45.03, -93.31))];
    const away = await make(at(44.5, -93.3));
    for (const [path, extra] of [
      ["/pitches/near", ""],
      ["/pitches/list", "filter=near&"],
    ]) {
      const ask = async (lat, lon) =>
        Object.fromEntries(
          (
            await s.call("GET", path, {
              cookie: b.cookie,
              query: `${extra}lat=${lat}&lon=${lon}`,
            })
          ).json.pitches.map((p) => [p.code, p.km]),
        );
      // two people in one town are told the same
      const one = await ask(44.96, -93.26);
      assert.deepEqual(one, { [town[0]]: 10, [town[1]]: 10, [away]: 60 });
      assert.deepEqual(await ask(45.04, -93.34), one, path);
    }
  });

  test(`${kind}: a city that is set shows to anyone, and a player without one shows none`, async () => {
    const { s, a, b, c } = await played();
    const look = async (who, cookie) =>
      (await s.call("GET", `/tag/${who.tag.slice(1)}`, { cookie })).json.player;
    const onCard = async (who) => {
      const res = await s.call("POST", "/account/card-token", {
        cookie: who.cookie,
        body: {},
      });
      assert.equal(res.status, 200);
      const { card } = readCard(res.json.card, CARD_KEY, s.now());
      return [card.country ?? null, card.city];
    };
    const city = { name: CITY.name, region: CITY.region };
    // b takes theirs off
    const off = await s.call("PUT", "/account/card", {
      cookie: b.cookie,
      body: { name: "Calm Cedar", king: "day", city: null },
    });
    assert.equal(off.status, 200);
    // no game shared with any of them but the player themself
    for (const cookie of [null, c.cookie, a.cookie])
      assert.deepEqual((await look(a, cookie)).city, city);
    // on the card a pitch shows to everyone there
    assert.deepEqual(await onCard(a), [CITY.country, city]);
    for (const cookie of [null, c.cookie, a.cookie])
      assert.equal("city" in (await look(b, cookie)), false);
    assert.deepEqual(await onCard(b), [null, null]);
  });

  test(`${kind}: when someone last played is for people they have played with, and no order tells it`, async () => {
    const { s, a, b, c } = await played();
    const p = (await s.make(a.cookie, { mode: "open" })).json.pitch;
    await s.keep(p.code, 1, { A: [a.id], B: [b.id] });
    await s.keep(p.code, 2, { A: [a.id], B: [b.id] });
    s.advance(DAY);
    // c played last, alone
    await s.keep(p.code, 3, { A: [c.id], B: [null] });
    const ask = async (cookie, sort) =>
      (
        await s.call("GET", `/pitch/${p.code}/players`, {
          cookie,
          query: `sort=${sort}`,
        })
      ).json.players;
    const everyone = [];
    for (let cookie of [null, c.cookie, b.cookie, a.cookie])
      for (const sort of ["games", "last"]) {
        const rows = [];
        let cursor = "";
        do {
          const page = (
            await s.call("GET", `/pitch/${p.code}/players`, {
              cookie,
              query: `sort=${sort}${cursor}`,
            })
          ).json;
          rows.push(...page.players);
          cursor = page.next ? `&cursor=${page.next}` : "";
        } while (cursor);
        everyone.push(rows.map((r) => [r.tag, r.last !== null]));
      }
    const [A, B, C] = [a.tag, b.tag, c.tag];
    const none = [
      [A, false],
      [B, false],
      [C, false],
    ];
    // a guest: no times, and "Last played" is the order of games
    assert.deepEqual(everyone.slice(0, 2), [none, none]);
    // c: their own alone
    assert.deepEqual(everyone[3], [
      [A, false],
      [C, true],
      [B, false],
    ]);
    // a and b: each other's
    for (const i of [4, 5, 6, 7])
      assert.deepEqual(everyone[i], [
        [A, true],
        [B, true],
        [C, false],
      ]);
    assert.ok((await ask(null, "last")).every((r) => r.last === null));
  });

  test(`${kind}: who plays on a pitch with a PIN is told to those it let in`, async () => {
    const { s, a, b, c } = await played();
    const p = (await s.make(a.cookie, { mode: "open", pin: "4071" })).json
      .pitch;
    await s.keep(p.code, 1, { A: [a.id], B: [b.id] });
    const seen = async (cookie) => {
      const card = (await s.call("GET", `/pitch/${p.code}`, { cookie })).json
        .pitch;
      const tag = (await s.call("GET", `/tag/${p.tag.slice(1)}`, { cookie }))
        .json.pitch;
      const list = (await s.call("GET", `/pitch/${p.code}/players`, { cookie }))
        .json;
      return [
        card.maker?.name ?? null,
        card.players.length,
        card.playersHidden === true,
        tag.players.length,
        tag.playersHidden === true,
        list.total,
        list.hidden === true,
      ];
    };
    const hidden = [null, 0, true, 0, true, 0, true];
    const shown = ["Brave Birch", 2, false, 2, false, 2, false];
    assert.deepEqual(await seen(null), hidden);
    assert.deepEqual(await seen(c.cookie), hidden);
    assert.deepEqual(await seen(a.cookie), shown);
    assert.deepEqual(await seen(b.cookie), shown);
    // let in, for a day
    await lobby(s, p.code, [a.id, c.id], 1);
    assert.deepEqual(await seen(c.cookie), shown);
    s.advance(DAY + 1000);
    assert.deepEqual(await seen(c.cookie), hidden);
  });

  test(`${kind}: following a pitch with a PIN is for those it let in, and lasts`, async () => {
    const { s, a, b, c } = await played();
    const p = (await s.make(a.cookie, { mode: "open", pin: "4071" })).json
      .pitch;
    const follow = (w, code = p.code) =>
      s.call("PUT", `/account/watch/${code}`, { cookie: w.cookie });
    const refused = await follow(c);
    assert.deepEqual([refused.status, refused.json.error], [403, "pin"]);
    assert.equal(await s.store.get(`acct#${c.id}`, `watch#${p.code}`), null);
    assert.equal((await follow(a)).status, 200);
    await lobby(s, p.code, [b.id], 1);
    assert.equal((await follow(b)).status, 200);
    s.advance(2 * DAY);
    assert.equal(
      (await s.store.get(`acct#${b.id}`, `watch#${p.code}`)).pin,
      true,
    );
    // a pitch without a PIN is followed by anyone, as before
    const open = (await s.make(a.cookie, { mode: "open" })).json.pitch;
    assert.equal((await follow(c, open.code)).status, 200);
  });

  test(`${kind}: a follow from before the PIN was asked for tells nothing until the pitch lets them in`, async () => {
    const sent = [];
    const ios = {
      send: async (n) => (sent.push(n.token), { ok: true }),
    };
    const { s, a, b, c } = await played({ senders: { ios } });
    const p = (await s.make(a.cookie, { mode: "open", pin: "4071" })).json
      .pitch;
    const token = "ab".repeat(32);
    await s.call("PUT", "/account/device", {
      cookie: c.cookie,
      body: { token, platform: "ios" },
    });
    const old = s.now();
    await s.store.put({
      pk: `acct#${c.id}`,
      sk: `watch#${p.code}`,
      at: old,
    });
    await s.store.put({
      pk: `pitch#${p.code}`,
      sk: `watcher#${c.id}`,
      at: old,
    });
    await lobby(s, p.code, [b.id], 1);
    assert.deepEqual(sent, []);
    // they join with the PIN: from then on the follow is a follow
    await lobby(s, p.code, [b.id, c.id], 2);
    await lobby(s, p.code, [b.id], 3);
    assert.deepEqual(sent, [token]);
  });

  test(`${kind}: taken off by the host: the follow goes and does not come back`, async () => {
    const { s, a, c } = await played();
    for (const pin of [undefined, "4071"]) {
      const p = (
        await s.make(a.cookie, { mode: "open", ...(pin ? { pin } : {}) })
      ).json.pitch;
      await lobby(s, p.code, [c.id], 1);
      const follow = () =>
        s.call("PUT", `/account/watch/${p.code}`, { cookie: c.cookie });
      assert.equal((await follow()).status, 200);
      const off = () =>
        s.push("removed", p.code, { account: c.id }, { k: "removed:7" });
      assert.deepEqual((await off()).json, { ok: true });
      assert.deepEqual((await off()).json, { ok: true });
      assert.equal(
        await s.store.get(`pitch#${p.code}`, `watcher#${c.id}`),
        null,
      );
      assert.deepEqual(
        (await s.call("GET", "/account/watch", { cookie: c.cookie })).json
          .watching,
        [],
      );
      await lobby(s, p.code, [c.id], 2);
      const again = await follow();
      assert.deepEqual([again.status, again.json.error], [403, "taken-off"]);
      const players = (
        await s.call("GET", `/pitch/${p.code}/players`, { cookie: c.cookie })
      ).json;
      assert.equal(players.hidden === true, Boolean(pin));
      const out = await s.call("GET", "/account/export", { cookie: c.cookie });
      assert.equal(out.status, 200);
      assert.ok(out.json.takenOff.some((x) => x.code === p.code));
    }
    const p = (await s.make(a.cookie, { mode: "open" })).json.pitch;
    for (const [body, k] of [
      [{ account: "not an id" }, "removed:1"],
      [{}, "removed:1"],
      [{ account: c.id }, "removed"],
    ])
      assert.equal((await s.push("removed", p.code, body, { k })).status, 400);
  });
}
