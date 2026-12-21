// Game modes on the api (backend/api/API.md "Modes"): a mode's pitch made by a flagged
// account, and a client that says nothing about modes answered byte for byte as if no
// mode's pitch were there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { grantModes, revokeModes } from "../../backend/api/modes-flag.mjs";
import { setup } from "./pitch-setup.mjs";

const both = (name, fn) => {
  for (const kind of ["memory", "dynamo"])
    test(`${kind}: ${name}`, () => fn(setup({ kind })));
};

both("a flagged account makes a mode's pitch, no other does", async (s) => {
  const { cookie, id } = await s.signIn("a@example.com");
  const none = await s.make(cookie, { variant: "baseball" });
  assert.deepEqual([none.status, none.json.error], [403, "variant"]);
  await grantModes(s.store, id, ["baseball"], { now: s.now });
  const made = await s.make(cookie, {
    variant: "baseball",
    pin: "1234",
  });
  assert.equal(made.status, 201);
  const p = made.json.pitch;
  assert.deepEqual(
    [p.variant, p.mode, p.open, p.scene, p.listed, p.pinCode, p.mine],
    ["baseball", "invite", false, null, false, "1234", true],
  );
  // the pitch server is told
  assert.equal((await s.record(p.code)).json.pitch.variant, "baseball");
  // a scene is the mode's own, never one of Kubb's
  const at = await s.make(cookie, {
    variant: "baseball",
    scene: "ballpark",
  });
  assert.equal(at.json.pitch.scene, "ballpark");
  assert.equal(
    (await s.record(at.json.pitch.code)).json.pitch.scene,
    "ballpark",
  );
  const refused = async (body, status, error, who = cookie) => {
    const r = await s.make(who, body);
    assert.deepEqual([r.status, r.json.error], [status, error]);
  };
  await refused({ variant: "power" }, 403, "variant");
  await refused({ variant: "cricket" }, 400, "bad-variant");
  await refused({ variant: 7 }, 400, "bad-variant");
  await refused({ variant: "baseball", quick: true }, 400, "bad-variant");
  await refused({ variant: "baseball", mode: "open" }, 400, "bad-mode");
  await refused({ variant: "baseball", scene: "mars" }, 400, "bad-scene");
  await refused({ variant: "baseball", scene: "No!" }, 400, "bad-scene");
  await refused({ scene: "ballpark" }, 400, "bad-scene");
  await refused({ variant: "baseball" }, 401, "signed-out", null);
  // taken away again, and the pitch stays
  await revokeModes(s.store, id, null, { now: s.now });
  await refused({ variant: "baseball" }, 403, "variant");
  // no `pitch-make` line on the dashboards
  assert.deepEqual(
    s.lines.filter((l) => l.event === "product" && l.action === "pitch-make"),
    [],
  );
});

both("a mode's pitch is read only when the request names it", async (s) => {
  const { cookie, id } = await s.signIn("a@example.com");
  await grantModes(s.store, id, ["baseball", "power"], { now: s.now });
  const { code, tag } = (await s.make(cookie, { variant: "baseball" })).json
    .pitch;
  const kubb = (await s.make(cookie, { scene: "beach", mode: "invite" })).json
    .pitch;
  const get = async (path, query) => {
    const r = await s.call("GET", path, { cookie, query });
    return [r.status, r.json.error ?? r.json.pitch?.variant ?? null];
  };
  for (const [path, error] of [
    [`/pitch/${code}`, "no-pitch"],
    [`/pitch/${code}/players`, "no-pitch"],
    [`/pitch/${code}/place`, "no-place"],
    [`/tag/${tag.slice(1)}`, "no-tag"],
  ]) {
    assert.deepEqual(await get(path), [404, error]);
    assert.deepEqual(await get(path, "variant=power"), [404, error]);
    for (const q of ["variant=baseball", "variant=any"])
      assert.equal((await get(path, q))[0], 200, path);
    assert.deepEqual(await get(path, "variant=x"), [400, "bad-variant"]);
  }
  assert.deepEqual(await get(`/pitch/${code}`, "variant=any"), [
    200,
    "baseball",
  ]);
  // its card by tag never says its code
  const card = await s.call("GET", `/tag/${tag.slice(1)}`, {
    query: "variant=any",
  });
  assert.equal(card.json.pitch.variant, "baseball");
  assert.equal(card.body.includes(code), false);
  // Kubb's pitch answers the same whatever is named
  assert.equal(
    (await s.call("GET", `/pitch/${kubb.code}`, { cookie })).body,
    (
      await s.call("GET", `/pitch/${kubb.code}`, {
        cookie,
        query: "variant=any",
      })
    ).body,
  );
  const mine = async (query) =>
    (
      await s.call("GET", "/account/pitches", { cookie, query })
    ).json.pitches.map((p) => [p.code, p.variant, p.mine]);
  assert.deepEqual(await mine(), [[kubb.code, undefined, true]]);
  assert.deepEqual(await mine("variant=baseball"), [[code, "baseball", true]]);
  assert.deepEqual(await mine("variant=power"), []);
  // its place is its mode's, and nobody follows it
  const scene = await s.call("PUT", `/pitch/${code}/scene`, {
    cookie,
    query: "variant=any",
    body: { scene: "snow" },
  });
  assert.deepEqual([scene.status, scene.json.error], [409, "fixed"]);
  const follow = await s.call("PUT", `/account/watch/${code}`, { cookie });
  assert.deepEqual([follow.status, follow.json.error], [403, "variant"]);
  // its owner pulls it up and opens it again
  assert.equal(
    (await s.call("DELETE", `/pitch/${code}`, { cookie })).status,
    204,
  );
  const again = (query) =>
    s.call("POST", `/pitch/${code}/open-again`, { cookie, query, body: {} });
  assert.equal((await again()).status, 404);
  assert.equal((await again("variant=baseball")).json.pitch.faded, null);
});

both("mode pitches change no answer a client without them gets", async (s) => {
  const a = await s.signIn("a@example.com");
  const b = await s.signIn("b@example.com");
  const kubb = (await s.make(a.cookie, { mode: "open" })).json.pitch;
  const tagOf = async (who) =>
    (await s.call("GET", "/account", { cookie: who.cookie })).json.account.tag;
  const aTag = (await tagOf(a)).slice(1);
  const answers = async () => {
    const out = {};
    for (const [who, cookie] of [
      ["guest", undefined],
      ["a", a.cookie],
      ["b", b.cookie],
    ])
      for (const [path, query] of [
        ["/pitches/list"],
        ["/pitches/list", "filter=yours"],
        ["/pitches/list", "filter=played"],
        ["/pitches/near", "lat=45&lon=-93"],
        ["/account/pitches"],
        ["/account/watch"],
        ["/account/games"],
        ["/account/badges"],
        ["/account/export"],
        [`/tag/${aTag}`],
        [`/pitch/${kubb.code}`],
        [`/pitch/${kubb.code}/players`],
      ]) {
        const r = await s.call("GET", path, { cookie, query });
        out[`${who} ${path}?${query ?? ""}`] = `${r.status} ${r.body}`;
      }
    return out;
  };
  const before = await answers();
  await grantModes(s.store, a.id, ["baseball", "power"], { now: s.now });
  for (const variant of ["baseball", "power"])
    assert.equal((await s.make(a.cookie, { variant })).status, 201);
  const after = await answers();
  // the export is the one answer that grows, for the account that made them
  const key = "a /account/export?";
  const { modePlaces, account, ...rest } = JSON.parse(after[key].slice(4));
  assert.deepEqual(modePlaces.map((p) => p.variant).sort(), [
    "baseball",
    "power",
  ]);
  const { modes, ...plain } = account;
  assert.deepEqual(modes, ["baseball", "power"]);
  const was = JSON.parse(before[key].slice(4));
  assert.deepEqual({ account: plain, ...rest }, { ...was });
  delete before[key];
  delete after[key];
  assert.deepEqual(after, before);
});

both("deleting the account lets its mode pitches go", async (s) => {
  const { cookie, id } = await s.signIn("a@example.com");
  await grantModes(s.store, id, ["power"], { now: s.now });
  const { code } = (await s.make(cookie, { variant: "power" })).json.pitch;
  assert.equal((await s.call("DELETE", "/account", { cookie })).status, 204);
  const row = await s.store.get(`pitch#${code}`, "place");
  assert.deepEqual([row.maker, row.unlisted], [undefined, true]);
  assert.deepEqual(await s.store.query(`acct#${id}`), []);
});
