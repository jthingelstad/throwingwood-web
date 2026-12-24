// The parts of a day one account, one network and all guests may use, so the day stays
// open to everyone else (API.md "Shares of the day's games" and "Limits"): games kept
// from Home, and sign-in mail. Over the memory stores and over DynamoDB's on a fake.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCOUNT_LIMITS, wideNetworkOf } from "../../backend/api/accounts.mjs";
import {
  dynamoAccountsStore,
  memoryAccountsStore,
} from "../../backend/api/accounts-store.mjs";
import { fakePlaces } from "../../backend/api/accounts-services.mjs";
import { LIMITS } from "../../backend/api/checks.mjs";
import { createApi } from "../../backend/api/core.mjs";
import { dynamoStore } from "../../backend/api/dynamo-store.mjs";
import { memoryStore } from "../../backend/api/memory-store.mjs";
import { NAMES } from "../../backend/pitch-server/names.mjs";
import { fakeDynamo } from "./fake-dynamo.mjs";

const ORIGIN = "https://play.throwingwood.com";
const DAY = 24 * 3600 * 1000;
const GAME = { mode: "solo", start: "{}", actions: [{ type: "throw" }] };

function setup(kind, { limits = {}, accountLimits = {} } = {}) {
  let t = Date.UTC(2026, 11, 9, 18);
  const now = () => t;
  const dynamo = kind === "dynamo";
  const store = dynamo
    ? dynamoAccountsStore({ client: fakeDynamo(), table: "accounts", now })
    : memoryAccountsStore({ now });
  const games = dynamo
    ? dynamoStore({ client: fakeDynamo(), table: "rooms", now })
    : memoryStore({ now });
  const mails = [];
  const lines = [];
  const kept = [];
  const api = createApi({
    store: games,
    origins: [ORIGIN],
    now,
    log: (line) => lines.push(line),
    limits: { ...LIMITS, ...limits },
    recordGame: async (g) => kept.push(g),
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
      limits: { ...ACCOUNT_LIMITS, ...accountLimits },
    },
  });
  let seq = 0;
  async function call(path, body, { ip, cookie } = {}) {
    const res = await api.handle({
      method: "POST",
      path: `/api${path}`,
      query: new URLSearchParams(),
      headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      body: Buffer.from(JSON.stringify(body)),
      ip: ip ?? `10.7.${++seq % 250}.9`,
    });
    return { ...res, json: JSON.parse(res.body) };
  }
  const start = (email, ip) =>
    call(
      "/account/start",
      { email, turnstile: "ok", newsletter: false },
      { ip },
    );
  const verify = (token) => call("/account/verify", { token });
  async function signIn(email) {
    assert.equal((await start(email)).status, 202);
    const token = /#t=([A-Za-z0-9_-]+)/.exec(mails.at(-1).text)[1];
    const res = await verify(token);
    assert.equal(res.status, 200);
    return res.headers["set-cookie"].split(";")[0];
  }
  const send = (from) => call("/game", { g: GAME }, from);
  return {
    start,
    signIn,
    verify,
    send,
    mails,
    lines,
    kept,
    games,
    advance: (ms) => (t += ms),
  };
}

test("a wider network is an IPv6 /48 and an IPv4 /24", () => {
  assert.equal(
    wideNetworkOf("2001:db8:7:1::5"),
    wideNetworkOf("2001:db8:7:ffff::5"),
  );
  assert.notEqual(
    wideNetworkOf("2001:db8:7::5"),
    wideNetworkOf("2001:db8:8::5"),
  );
  assert.equal(wideNetworkOf("192.0.2.7"), "192.0.2");
  assert.equal(wideNetworkOf(null), null);
});

for (const kind of ["memory", "dynamo"]) {
  // a day of 16: an account 2, one network's guests 4, one network 8, all guests 8
  const day = { gamesPerDay: 16 };

  test(`${kind}: one account's share of the day's games ends before anyone else's`, async () => {
    const s = setup(kind, { limits: day });
    const a = await s.signIn("a@example.com");
    const b = await s.signIn("b@example.com");
    for (let i = 0; i < 2; i++)
      assert.equal((await s.send({ cookie: a })).status, 200);
    // from any network, the answer clients already read as "try again later"
    const over = await s.send({ cookie: a });
    assert.deepEqual([over.status, over.json.error], [429, "too-many"]);
    assert.equal((await s.send({ cookie: b })).status, 200);
    assert.equal((await s.send()).status, 200);
    s.advance(DAY);
    assert.equal((await s.send({ cookie: a })).status, 200);
  });

  test(`${kind}: one network's guests leave room for other guests, and all guests for players`, async () => {
    const s = setup(kind, { limits: day });
    const cookie = await s.signIn("a@example.com");
    for (let i = 0; i < 4; i++)
      assert.equal((await s.send({ ip: `2001:db8:1:${i}::1` })).status, 200);
    assert.equal((await s.send({ ip: "2001:db8:1:9::1" })).status, 429);
    // a player on that network still sends theirs
    assert.equal((await s.send({ ip: "2001:db8:1:9::1", cookie })).status, 200);
    for (let i = 0; i < 4; i++)
      assert.equal((await s.send({ ip: "192.0.2.4" })).status, 200);
    assert.equal((await s.send({ ip: "198.51.100.4" })).status, 429);
    assert.equal((await s.send({ ip: "198.51.100.4", cookie })).status, 200);
  });

  test(`${kind}: one network's share holds whoever is signed in there; what it is refused counts for nobody else`, async () => {
    const s = setup(kind, { limits: day });
    const ip = "192.0.2.4";
    const players = [];
    for (const n of "abcde") players.push(await s.signIn(`${n}@example.com`));
    for (const cookie of players.slice(0, 4))
      for (let i = 0; i < 2; i++)
        assert.equal((await s.send({ ip, cookie })).status, 200);
    for (let i = 0; i < 2; i++)
      assert.equal((await s.send({ ip, cookie: players[4] })).status, 429);
    for (let i = 0; i < 8; i++)
      assert.equal(
        (await s.send({ ip: `203.0.${i}.1` })).status,
        200,
        "the other half of the day is there",
      );
    s.advance(DAY);
    // a day later the network is full again: what it refuses is not the player's to lose
    for (let i = 0; i < 4; i++)
      assert.equal((await s.send({ ip })).status, 200);
    for (const cookie of players.slice(0, 2))
      for (let i = 0; i < 2; i++)
        assert.equal((await s.send({ ip, cookie })).status, 200);
    for (let i = 0; i < 3; i++)
      assert.equal((await s.send({ ip, cookie: players[4] })).status, 429);
    for (let i = 0; i < 2; i++)
      assert.equal(
        (await s.send({ ip: "198.51.100.4", cookie: players[4] })).status,
        200,
        "from home the whole share is there",
      );
  });

  test(`${kind}: a full day gives a refused game back to its shares`, async () => {
    const s = setup(kind, { limits: day });
    const cookie = await s.signIn("a@example.com");
    const back = [];
    const { returnGameShare } = s.games;
    s.games.returnGameShare = (...a) => {
      back.push(a[1].split("#")[0]);
      return returnGameShare(...a);
    };
    s.games.countRecord = async () => false;
    assert.equal((await s.send({ cookie })).status, 429);
    assert.deepEqual(back, ["acct", "net"]);
    s.games.countRecord = async () => true;
    for (let i = 0; i < 2; i++)
      assert.equal((await s.send({ cookie })).status, 200);
  });

  test(`${kind}: the shares hold for bytes too, and no cap is no share`, async () => {
    const size = JSON.stringify(GAME).length;
    const s = setup(kind, { limits: { gameBytesPerDay: size * 8 } });
    const cookie = await s.signIn("a@example.com");
    assert.equal((await s.send({ cookie })).status, 200);
    assert.equal((await s.send({ cookie })).status, 429);
    const free = setup(kind);
    for (let i = 0; i < 20; i++)
      assert.equal((await free.send({ ip: "192.0.2.4" })).status, 200);
  });

  test(`${kind}: part of the day's mail is the players', and the answer says nothing of who is one`, async () => {
    const s = setup(kind, {
      accountLimits: { mailsPerDay: 5, newMailsPerDay: 3 },
    });
    await s.signIn("player@example.com");
    for (const n of ["x", "y"]) await s.start(`${n}@example.com`);
    assert.equal(s.mails.length, 3);
    const stranger = await s.start("z@example.com");
    assert.equal(s.mails.length, 3, "no mail for an address with no player");
    assert.equal(
      s.lines.filter((l) => l.action === "account-start").at(-1).outcome,
      "day-full",
    );
    const player = await s.start("player@example.com");
    assert.equal(s.mails.length, 4);
    assert.deepEqual(
      [stranger.status, stranger.json],
      [player.status, player.json],
    );
    // the whole day's gone: the same refusal for both
    await s.start("player@example.com");
    for (const who of ["player", "z"]) {
      const over = await s.start(`${who}@example.com`);
      assert.deepEqual([over.status, over.json.error], [429, "slow-down"]);
    }
    s.advance(DAY);
    assert.equal((await s.start("z@example.com")).status, 202);
    assert.equal(s.mails.length, 6);
  });

  test(`${kind}: a code sent before the day's mail ran out still signs in`, async () => {
    const s = setup(kind, { accountLimits: { newMailsPerDay: 1 } });
    await s.start("new@example.com");
    const token = /#t=([A-Za-z0-9_-]+)/.exec(s.mails.at(-1).text)[1];
    assert.equal((await s.start("new@example.com")).status, 202);
    assert.equal(s.mails.length, 1);
    assert.equal((await s.verify(token)).status, 200);
  });

  test(`${kind}: one wider network's sign-in mails a day`, async () => {
    const s = setup(kind, { accountLimits: { linksPerNetworkDay: 3 } });
    for (let i = 0; i < 3; i++)
      assert.equal(
        (await s.start(`p${i}@example.com`, `2001:db8:1:${i}::1`)).status,
        202,
      );
    const over = await s.start("p3@example.com", "2001:db8:1:3::1");
    assert.deepEqual([over.status, over.json.error], [429, "slow-down"]);
    assert.equal(
      (await s.start("p3@example.com", "2001:db8:2:3::1")).status,
      202,
    );
  });
}

test("a share that cannot be counted lets the game in, logged", async () => {
  const s = setup("memory", { limits: { gamesPerDay: 16 } });
  s.games.countGameShare = async () => {
    throw new Error("throttled");
  };
  assert.equal((await s.send()).status, 200);
  assert.equal(s.kept.length, 1);
  assert.equal(
    s.lines.find((l) => l.event === "error").error,
    "game share count",
  );
});
