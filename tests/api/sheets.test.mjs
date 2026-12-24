// A game's score sheet (backend/api/sheets.mjs, API.md "A game's score sheet"): only a
// game in the caller's own log; a one-device match from its own recording (its `file`,
// or played again), a pitch's game from its kept replay through the reel function (a
// stub here: tests/reel/sheet.test.mjs is the reel side, on the engine); kept on the
// account after the first read; over the memory table and the DynamoDB one on a fake.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../../backend/api/core.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { memoryRecords, s3GameEraser } from "../../backend/api/records.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { sign } from "../../backend/api/push.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const T0 = Date.UTC(2026, 11, 12, 18, 0, 0);
const ORIGIN = "https://play.throwingwood.com";
const SECRET = "test-push-key";
const CODE = "k7mpq2rstw";
const MADE = T0 - 60_000;
const SNAP = JSON.stringify({ save: { game: { winner: "A", turn: 9 } } });
const FILE = '[Notation "2"]\n[Event "Throwing Wood"]\n1. A x\n';

function setup({
  kind = "memory",
  render = null,
  records = memoryRecords(),
  eraseGames = records.eraseGames,
} = {}) {
  let t = T0;
  const now = () => t;
  const mails = [];
  const asked = [];
  const fake = kind === "dynamo" ? fakeDynamo() : null;
  const store =
    kind === "dynamo"
      ? dynamoAccountsStore({ client: fake, table: "accounts", now })
      : memoryAccountsStore({ now });
  const pitches = memoryStore({ now });
  const api = createApi({
    store: pitches,
    origins: [ORIGIN],
    now,
    secret: async () => SECRET,
    log: (l) => process.env.SHEET_LOG && console.log(JSON.stringify(l)),
    recordPush: async () => "kept",
    recordGame: records.recordGame,
    readGame: records.readGame,
    eraseGames,
    renderSheet: async (input) => {
      asked.push(input);
      return render
        ? render(input)
        : { ok: true, engine: "2.1.0", name: "made.txt", text: "made\n" };
    },
    reelEngines: ["2.1"],
    accounts: {
      store,
      sendMail: async (m) => mails.push(m),
      turnstile: async () => "pass",
      turnstileMode: "enforce",
      newsletter: null,
      places: fakePlaces(),
      names: NAMES,
      cookie: { name: "__Host-tw_session", secure: true },
      signinOrigin: ORIGIN,
    },
    // badges, so a signed-in player's match on one device is kept and logged
    badges: {
      store,
      runBadges: async (job) =>
        job.count
          ? {
              ok: true,
              engine: "2.1.0",
              adornments: [10, 30, 60],
              counts: job.count.players.map(() => ({
                badges: [],
                levels: 0,
                adornment: 0,
              })),
            }
          : {
              ok: true,
              engine: "2.1.0",
              match: {},
              seats: [
                {
                  side: "A",
                  seat: 1,
                  bot: false,
                  result: "won",
                  date: job.facts.date,
                },
                { side: "B", seat: 1, bot: true, level: "club" },
              ],
            },
    },
    // the push function's games log at keep
    watch: { store, apns: null },
  });
  async function call(path, { cookie, query = "", body, method = "GET" } = {}) {
    const res = await api.handle({
      method,
      path: `/api${path}`,
      query: new URLSearchParams(query),
      // Kubb: Pitchside is a native app: no Origin
      headers: { ...(cookie ? { cookie } : {}) },
      body:
        body === undefined
          ? Buffer.alloc(0)
          : Buffer.from(JSON.stringify(body)),
      ip: "10.3.0.9",
    });
    return { ...res, json: res.body ? JSON.parse(res.body) : null };
  }
  // signed in on Pitchside and in a browser (`own`), which alone may delete the account
  async function signIn(email) {
    const { cookie: own } = await session(email, null);
    return { ...(await session(email, "pitchside")), own };
  }
  const leave = (who) =>
    call("/account", { method: "DELETE", cookie: who.own });
  async function session(email, app) {
    await call("/account/start", {
      method: "POST",
      body: { email, newsletter: false },
    });
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await call("/account/verify", {
      method: "POST",
      body: { token, ...(app ? { app } : {}) },
    });
    assert.equal(res.status, 200, res.body);
    return {
      cookie: res.headers["set-cookie"].split(";")[0],
      id: res.json.account.id,
    };
  }
  const sheet = (who, game) =>
    call("/account/sheet", { cookie: who?.cookie, query: `game=${game}` });
  // a one-device match sent by a signed-in player: its tag
  async function deviceGame(who, extra = {}) {
    const res = await call("/game", {
      method: "POST",
      cookie: who.cookie,
      body: {
        g: {
          mode: "solo",
          engine: "2.1.0",
          start: "{}",
          actions: [{ type: "throw" }],
          hashes: ["1"],
          options: {},
          ...extra,
        },
      },
    });
    assert.equal(res.status, 200, res.body);
    return res.json.tag;
  }
  // match n kept on the pitch, with the seats' accounts: its tag
  async function keepMatch({ n = 1, accounts, watched, engine = "2.1" }) {
    const body = {
      pitch: CODE,
      n,
      at: t,
      meta: { v: 1, engine, setup: {} },
      h0: "0",
      log: [{ a: { type: "throw" }, h: "1", ts: t }],
      accounts,
      ...(watched ? { watched } : {}),
    };
    const raw = Buffer.from(
      JSON.stringify({
        v: 1,
        pitch: CODE,
        made: MADE,
        k: `keep:${n}`,
        topic: "keep",
        sent: t,
        body,
      }),
    );
    const res = await api.handle({
      method: "POST",
      path: "/push",
      query: new URLSearchParams(),
      headers: {
        "x-pitch-scope": "production",
        "x-pitch-signature": sign(raw, SECRET),
        "idempotency-key": `${CODE}:${MADE}:keep:${n}`,
      },
      body: raw,
    });
    assert.equal(res.status, 200, res.body);
    // kept a year, as the pitch server's final snapshot is
    await pitches.putFinal(CODE, {
      made: MADE,
      n,
      snap: SNAP,
      exp: Math.floor(t / 1000) + 366 * 24 * 3600,
    });
    const tag = (await store.get(`pitch#${CODE}`, `gtag#${MADE}#000${n}`))?.tag;
    assert.ok(tag);
    return tag;
  }
  return {
    api,
    call,
    signIn,
    leave,
    sheet,
    deviceGame,
    keepMatch,
    store,
    pitches,
    records,
    asked,
    advance: (ms) => (t += ms),
  };
}

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: a one-device match's sheet is its own file, kept after the first read`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const b = await s.signIn("bert@example.com");
    const tag = await s.deviceGame(a, { file: FILE, name: "anna.txt" });
    // signed out
    const out = await s.sheet(null, tag);
    assert.equal(out.status, 401);
    assert.equal(out.json.error, "signed-out");
    // yours, by tag with or without "#", any case
    const got = await s.sheet(a, tag.slice(1).toLowerCase());
    assert.equal(got.status, 200, got.body);
    assert.deepEqual(got.json, { tag, name: "anna.txt", text: FILE });
    assert.equal(
      s.asked.length,
      0,
      "a file sent with the match is used as it is",
    );
    // not yours, unknown, not a tag: no-game, alike
    for (const game of [tag, "#ZZZZZZZZ", "nonsense"]) {
      const no = await s.sheet(b, encodeURIComponent(game));
      assert.equal(no.status, 404, game);
      assert.equal(no.json.error, "no-game");
    }
    assert.equal((await s.sheet(a, "")).json.error, "bad-message");
    // the second read is the kept sheet: the recording is not read again
    s.records.kept.clear();
    assert.deepEqual((await s.sheet(a, tag)).json, got.json);
    // it goes with the account
    assert.equal((await s.leave(a)).status, 204);
    assert.equal(
      (await s.store.query(`acct#${a.id}`)).filter((r) =>
        r.sk.startsWith("sheet#"),
      ).length,
      0,
    );
  });

  test(`${kind}: an iPhone's match (no file) is played again by the reel function`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const tag = await s.deviceGame(a);
    const got = await s.sheet(a, tag);
    assert.equal(got.status, 200, got.body);
    assert.deepEqual(got.json, { tag, name: "made.txt", text: "made\n" });
    assert.deepEqual(s.asked, [
      {
        engine: "2.1.0",
        start: "{}",
        actions: [{ type: "throw" }],
        hashes: ["1"],
      },
    ]);
    await s.sheet(a, tag);
    assert.equal(s.asked.length, 1, "kept: asked once");
  });

  test(`${kind}: a pitch's game from its kept replay; watched too; none past its year`, async () => {
    let answer = null;
    const s = setup({ kind, render: () => answer });
    const a = await s.signIn("anna@example.com");
    const w = await s.signIn("will@example.com");
    const o = await s.signIn("otto@example.com");
    answer = { ok: true, engine: "2.1.0", name: "pitch.txt", text: "pitch\n" };
    const tag = await s.keepMatch({
      accounts: { A: [a.id], B: [null] },
      watched: [w.id],
    });
    const got = await s.sheet(a, tag);
    assert.equal(got.status, 200, got.body);
    assert.deepEqual(got.json, { tag, name: "pitch.txt", text: "pitch\n" });
    const replay = JSON.parse(s.asked[0]);
    assert.equal(replay.engine, "2.1");
    assert.ok(Array.isArray(replay.log));
    // the watcher's log has it too; a player not on it does not
    assert.equal((await s.sheet(w, tag)).status, 200);
    assert.equal((await s.sheet(o, tag)).json.error, "no-game");
    // the renderer refuses (a game that does not replay, Kid rules): no-sheet
    const tag2 = await s.keepMatch({
      n: 2,
      accounts: { A: [a.id], B: [null] },
    });
    answer = { ok: false, why: "does-not-replay" };
    const none = await s.sheet(a, tag2);
    assert.equal(none.status, 404);
    assert.equal(none.json.error, "no-sheet");
    // busy or failing: 503, and nothing kept
    answer = Promise.reject(new Error("throttled"));
    answer.catch(() => {});
    assert.equal((await s.sheet(a, tag2)).json.error, "unavailable");
    // a reel function that does not know the ask yet: 503, not a sheet
    answer = { state: "refused", why: "input" };
    assert.equal((await s.sheet(a, tag2)).status, 503);
    // an engine the reel function does not carry: no-sheet, never asked
    const before = s.asked.length;
    const tag3 = await s.keepMatch({
      n: 3,
      accounts: { A: [a.id], B: [null] },
      engine: "1.13",
    });
    assert.equal((await s.sheet(a, tag3)).json.error, "no-sheet");
    assert.equal(s.asked.length, before);
    // the replay gone after its year (signed in again: a session lasts 90 days)
    s.advance(400 * 24 * 3600 * 1000);
    const a2 = await s.signIn("anna@example.com");
    const gone = await s.sheet(a2, tag2);
    assert.equal(gone.json.error, "no-sheet");
    // the first game's sheet was kept: still there
    assert.equal((await s.sheet(a2, tag)).json.text, "pitch\n");
  });
}

// API.md "The newsletter, your data, leaving": a deleted account's one-device
// recordings go with it, nobody else's; a recording that cannot be deleted stops the
// deletion before any row goes, and the retry finishes it.
const recordingsOf = async (s, who) =>
  (await s.store.query(`acct#${who.id}`))
    .filter((r) => r.sk.startsWith("log#") && r.record)
    .map((r) => r.record);

for (const kind of ["memory", "dynamo"]) {
  test(`${kind}: deleting an account deletes its recordings and nobody else's`, async () => {
    const s = setup({ kind });
    const a = await s.signIn("anna@example.com");
    const b = await s.signIn("bert@example.com");
    await s.deviceGame(a, { file: FILE });
    s.advance(60_000);
    // another match (another start, so its own match key)
    await s.deviceGame(a, { start: '{"n":2}' });
    s.advance(60_000);
    await s.deviceGame(b, { start: '{"n":3}' });
    // a guest's match: kept, on no account
    const guest = await s.call("/game", {
      method: "POST",
      body: {
        g: {
          mode: "solo",
          engine: "2.1.0",
          start: "{}",
          actions: [{ type: "throw" }],
        },
      },
    });
    assert.equal(guest.status, 200, guest.body);
    const anna = await recordingsOf(s, a);
    const bert = await recordingsOf(s, b);
    assert.equal(anna.length, 2);
    assert.equal(bert.length, 1);
    const before = [...s.records.kept.keys()].filter((k) =>
      k.startsWith("games/browser/"),
    );
    assert.equal(before.length, 4);
    assert.equal((await s.leave(a)).status, 204);
    const after = [...s.records.kept.keys()].filter((k) =>
      k.startsWith("games/browser/"),
    );
    assert.deepEqual(
      after.sort(),
      before.filter((k) => !anna.includes(k)).sort(),
      "only the deleted account's recordings are gone",
    );
    for (const k of bert) assert.ok(s.records.kept.has(k));
    assert.deepEqual(await s.store.query(`acct#${a.id}`), []);
  });

  test(`${kind}: a recording that cannot be deleted stops the deletion; the retry finishes it`, async () => {
    const records = memoryRecords();
    let refuse = true;
    const asked = [];
    const s = setup({
      kind,
      records,
      eraseGames: async (keys) => {
        asked.push(keys);
        if (refuse) throw new Error("AccessDenied");
        return records.eraseGames(keys);
      },
    });
    const a = await s.signIn("anna@example.com");
    await s.deviceGame(a);
    const [key] = await recordingsOf(s, a);
    assert.ok(records.kept.has(key));
    const rows = (await s.store.query(`acct#${a.id}`)).length;
    assert.equal((await s.leave(a)).status, 500);
    // nothing of the account went: its rows, so its recordings' keys, are all there
    assert.equal((await s.store.query(`acct#${a.id}`)).length, rows);
    assert.ok(records.kept.has(key));
    // and the account is closed to play (signed-in calls refuse it) until it is done
    assert.equal((await s.call("/account", { cookie: a.cookie })).status, 401);
    refuse = false;
    assert.equal((await s.leave(a)).status, 204);
    assert.deepEqual(asked, [[key], [key]]);
    assert.ok(!records.kept.has(key));
    assert.deepEqual(await s.store.query(`acct#${a.id}`), []);
  });
}

test("a lost deletion session: the next verified sign-in deletes the recordings first", async () => {
  const records = memoryRecords();
  let refuse = true;
  const s = setup({
    records,
    eraseGames: async (keys) => {
      if (refuse) throw new Error("AccessDenied");
      return records.eraseGames(keys);
    },
  });
  const a = await s.signIn("anna@example.com");
  await s.deviceGame(a);
  const [key] = await recordingsOf(s, a);
  assert.equal((await s.leave(a)).status, 500);
  refuse = false;
  const fresh = await s.signIn("anna@example.com");
  assert.notEqual(fresh.id, a.id);
  assert.ok(!records.kept.has(key));
  assert.deepEqual(await s.store.query(`acct#${a.id}`), []);
});

test("the bucket's eraser: recordings only, a thousand a call, nothing left unsaid", async () => {
  const sent = [];
  let errors = [];
  const client = {
    send: async (cmd) => {
      sent.push(cmd.input);
      return { Errors: errors };
    },
  };
  const erase = s3GameEraser({ client, bucket: "games" });
  const keys = Array.from(
    { length: 1001 },
    (_, i) =>
      `games/browser/2026-12-21/${String(i).padStart(13, "0")}-x.json.gz`,
  );
  // other prefixes and climbing keys are never asked for; a key twice is asked once
  const n = await erase([
    ...keys,
    keys[0],
    "games/pitch/k7mpq2rstw/1/1-1.json.gz",
    "reports/2026-12-21/1-x.json.gz",
    "games/browser/../reports/x",
    null,
  ]);
  assert.equal(n, 1001);
  assert.deepEqual(
    sent.map((i) => [i.Bucket, i.Delete.Quiet, i.Delete.Objects.length]),
    [
      ["games", true, 1000],
      ["games", true, 1],
    ],
  );
  assert.deepEqual(
    sent.flatMap((i) => i.Delete.Objects.map((o) => o.Key)),
    keys,
  );
  // none: no call
  sent.length = 0;
  assert.equal(await erase([]), 0);
  assert.equal(sent.length, 0);
  // a key S3 could not delete throws
  errors = [{ Key: keys[0], Code: "AccessDenied" }];
  await assert.rejects(erase([keys[0]]), /AccessDenied/);
});

test("an older one-device game with no recording kept has no sheet", async () => {
  const s = setup();
  const a = await s.signIn("anna@example.com");
  const tag = await s.deviceGame(a);
  // as rows written before this call came: no `record`
  for (const r of await s.store.query(`acct#${a.id}`, "log#")) {
    delete r.record;
    await s.store.put(r);
  }
  const res = await s.sheet(a, tag);
  assert.equal(res.status, 404);
  assert.equal(res.json.error, "no-sheet");
});

test("the hour's limit", async () => {
  const s = setup();
  const a = await s.signIn("anna@example.com");
  const tag = await s.deviceGame(a, { file: FILE, name: "anna.txt" });
  for (let i = 0; i < 120; i++)
    assert.equal((await s.sheet(a, tag)).status, 200);
  const over = await s.sheet(a, tag);
  assert.equal(over.status, 429);
  assert.equal(over.json.error, "slow-down");
});
