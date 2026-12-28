// What a pitch plays (backend/api/API.md "What a pitch plays"): one pitch for every mode,
// its record following the host's pick, and a client that names no mode answered as if
// only Kubb's pitches were there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { modeScene } from "../../backend/pitch-server/variants.ts";
import { modesPlayed } from "../../backend/api/social-writes.ts";
import { setup } from "./pitch-setup.mjs";

const both = (name, fn) => {
  for (const kind of ["memory", "dynamo"])
    test(`${kind}: ${name}`, () => fn(setup({ kind })));
};
const SPEED = { variant: "speed", game: "kubb99", scene: "speedway" };
const KUBB = { scene: "beach" };
const pick = (s, code, at, what) =>
  s.push("game", code, { at, pick: what }, { k: `game:${at}` });
const read = async (s, code, query = "variant=any") =>
  (await s.call("GET", `/pitch/${code}`, { query })).json;
const listed = async (s, query = "", cookie) =>
  (await s.call("GET", "/pitches/list", { query, cookie })).json;

both("a pitch is made with no mode and no scene to choose", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const made = await s.call("POST", "/pitches", {
    cookie,
    body: { any: true, mode: "open" },
  });
  assert.equal(made.status, 201, made.body);
  assert.equal(made.json.pitch.mode, "open");
  assert.equal(made.json.pitch.open, true);
  assert.equal("variant" in made.json.pitch, false);
  // one that starts on a mode is as open as any
  const speed = await s.call("POST", "/pitches", {
    cookie,
    body: { any: true, mode: "open", variant: "speed", game: "kingrace" },
  });
  assert.equal(speed.status, 201, speed.body);
  assert.deepEqual(
    [speed.json.pitch.mode, speed.json.pitch.variant, speed.json.pitch.game],
    ["open", "speed", "kingrace"],
  );
});

both(
  "the record follows what the host picks, the newest standing",
  async (s) => {
    const { cookie } = await s.signIn("a@example.com");
    const { code } = (await s.make(cookie, { mode: "open" })).json.pitch;
    const at = s.now();
    assert.equal((await pick(s, code, at + 10, SPEED)).status, 200);
    let p = (await read(s, code)).pitch;
    assert.deepEqual(
      [p.variant, p.game, p.scene],
      ["speed", "kubb99", "speedway"],
    );
    // the pitch server, waking, is told the same
    assert.equal((await s.record(code)).json.pitch.variant, "speed");
    // one that comes late changes nothing, and one sent again is the same
    await pick(s, code, at + 5, KUBB);
    await pick(s, code, at + 10, SPEED);
    assert.equal((await read(s, code)).pitch.variant, "speed");
    // a client that names no mode is not told of it
    assert.notEqual((await s.call("GET", `/pitch/${code}`)).status, 200);
    await pick(s, code, at + 20, KUBB);
    p = (await read(s, code)).pitch;
    assert.deepEqual(
      ["variant" in p, "game" in p, p.scene],
      [false, false, "beach"],
    );
    assert.equal((await s.call("GET", `/pitch/${code}`)).status, 200);
  },
);

both("once a host has picked, the scene is the game's to choose", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const { code } = (await s.make(cookie, {})).json.pitch;
  const scene = (to) =>
    s.call("PUT", `/pitch/${code}/scene`, { cookie, body: { scene: to } });
  assert.equal((await scene("mars")).status, 200);
  await pick(s, code, s.now() + 1, KUBB);
  const no = await scene("mars");
  assert.deepEqual([no.status, no.json.error], [409, "not-made"]);
  const { pitch } = (await s.call("GET", `/pitch/${code}`)).json;
  assert.equal(pitch.scene, "beach");
});

both("a pick that says nothing readable is refused", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const { code } = (await s.make(cookie, {})).json.pitch;
  const at = s.now();
  for (const bad of [null, { variant: 7 }, { variant: "Speed!" }])
    assert.equal((await pick(s, code, at, bad)).status, 400);
  assert.equal(
    (await s.push("game", code, { at, pick: SPEED }, { k: "game:1" })).status,
    400,
  );
  // a pitch with no record keeps nothing, and is not asked for again
  assert.equal((await pick(s, "zzzzzzzzzzzz", at, SPEED)).status, 200);
});

both("the lists say what is played, to those who ask", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const kubb = (await s.make(cookie, { mode: "open" })).json.pitch.tag;
  const { code, tag } = (await s.make(cookie, { mode: "open" })).json.pitch;
  await pick(s, code, s.now() + 1, SPEED);
  // the list is read again once what it kept is old
  s.advance(10 * 60_000);
  const tags = async (query) =>
    (await listed(s, query)).pitches
      .map((p) => p.tag)
      .filter((t) => t === tag || t === kubb)
      .sort();
  assert.deepEqual(await tags(""), [kubb]);
  assert.deepEqual(await tags("variant=kubb"), [kubb]);
  assert.deepEqual(await tags("variant=speed"), [tag]);
  assert.deepEqual(await tags("variant=any"), [kubb, tag].sort());
  const row = (await listed(s, "variant=any")).pitches.find(
    (p) => p.tag === tag,
  );
  assert.deepEqual(
    [row.variant, row.game, row.scene],
    ["speed", "kubb99", "speedway"],
  );
  // the maker's own, the same way
  const mine = async (query) =>
    (await s.call("GET", "/account/pitches", { query, cookie })).json.pitches
      .map((p) => p.tag)
      .sort();
  assert.deepEqual(await mine(""), [kubb]);
  assert.deepEqual(await mine("variant=any"), [kubb, tag].sort());
});

both("back at Kubb, the list has the live scene at once", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const { code, tag } = (await s.make(cookie, { mode: "open" })).json.pitch;
  await pick(s, code, s.now() + 1, SPEED);
  s.advance(10 * 60_000);
  // read now, and so kept a while with Speed's scene
  assert.equal((await listed(s, "variant=speed")).pitches.length, 1);
  s.setLive([{ pitch: code, variant: null, scene: "day", players: 1 }]);
  const row = async (query) =>
    (await listed(s, query)).pitches.find((p) => p.tag === tag);
  assert.equal((await row("")).scene, "day");
  assert.equal((await row("scene=day")).scene, "day");
  assert.equal(await row("scene=speedway"), undefined);
});

both("a pick that names no scene takes the game's own", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const { code } = (await s.make(cookie, { mode: "open" })).json.pitch;
  const at = s.now();
  await pick(s, code, at + 1, SPEED);
  await pick(s, code, at + 2, { variant: "power", game: null, scene: null });
  const power = (await read(s, code)).pitch;
  assert.equal(power.variant, "power");
  assert.equal(power.scene, modeScene("power"));
  await pick(s, code, at + 3, { variant: null, game: null, scene: null });
  assert.equal((await read(s, code)).pitch.scene, "day");
});

both(
  "a pitch made for a mode is its maker's when Kubb is played",
  async (s) => {
    const { cookie } = await s.signIn("a@example.com");
    const { code } = (
      await s.call("POST", "/pitches", {
        cookie,
        body: { mode: "invite", variant: "speed" },
      })
    ).json.pitch;
    const mine = async () =>
      (await s.call("GET", "/account/pitches", { cookie })).json.pitches.length;
    const yours = async () =>
      (await s.call("GET", "/pitches/list", { cookie, query: "filter=yours" }))
        .json.pitches.length;
    assert.deepEqual([await mine(), await yours()], [0, 0]);
    await pick(s, code, s.now() + 1, KUBB);
    assert.deepEqual([await mine(), await yours()], [1, 1]);
  },
);

both("near a point, a mode's list is that mode's alone", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const place = { mode: "nearby", point: { lat: 45, lon: -93 } };
  const kubb = (await s.make(cookie, place)).json.pitch.tag;
  const { code, tag } = (await s.make(cookie, place)).json.pitch;
  await pick(s, code, s.now() + 1, SPEED);
  const near = async (more) =>
    (
      await s.call("GET", "/pitches/near", { query: `lat=45&lon=-93${more}` })
    ).json.pitches
      .map((p) => p.tag)
      .sort();
  assert.deepEqual(await near(""), [kubb]);
  assert.deepEqual(await near("&variant=speed"), [tag]);
  assert.deepEqual(await near("&variant=any"), [kubb, tag].sort());
});

both("a pitch is followed whatever is played there", async (s) => {
  const { cookie } = await s.signIn("a@example.com");
  const { code } = (await s.make(cookie, { mode: "open" })).json.pitch;
  await pick(s, code, s.now() + 1, SPEED);
  const follow = (query) =>
    s.call("PUT", `/account/watch/${code}`, { cookie, query, body: {} });
  const refused = await follow("");
  assert.equal(refused.json.error, "variant");
  const done = await follow("variant=any");
  assert.ok(done.status < 300, done.body);
});

both(
  "a profile has a pitch they only played modes on, once it is on Kubb",
  async (s) => {
    const { cookie } = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    const { code, tag } = (await s.make(cookie, { mode: "open" })).json.pitch;
    // as a mode's match there leaves it (mode-games.ts)
    await s.store.put({
      pk: `acct#${b.id}`,
      sk: `mode-played#${code}`,
      at: s.now(),
    });
    const who = (await s.call("GET", "/account", { cookie: b.cookie })).json
      .account.tag;
    const shown = async (query = "") =>
      (
        await s.call("GET", `/tag/${who.slice(1)}`, { query })
      ).json.player.pitchList.map((p) => p.tag);
    await pick(s, code, s.now() + 1, SPEED);
    assert.deepEqual(await shown(), []);
    assert.deepEqual(await shown("variant=any"), [tag]);
    await pick(s, code, s.now() + 2, KUBB);
    assert.deepEqual(await shown(), [tag]);
  },
);

test("a pitch's games are told apart by mode", () => {
  assert.deepEqual(modesPlayed({ games: 9, games_speed: 5, picked: 1 }), {
    speed: 5,
    kubb: 4,
  });
  // one that was only ever a mode's, from before they were counted
  assert.deepEqual(modesPlayed({ games: 3, variant: "power" }), { power: 3 });
  assert.deepEqual(
    modesPlayed({ games: 3, variant: "power", games_power: 1 }),
    {
      power: 3,
    },
  );
  assert.deepEqual(modesPlayed({}), {});
});
