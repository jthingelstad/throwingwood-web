// A game mode's pitch from end to end on this machine: the api, the pitch server's core
// and real sockets (tools/pitch-dev.mjs). Two accounts make, join, start, leave and come
// back (one on another device) and finish; a guest's pitch is played by a guest and an
// account, with a display on it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { startPitchServer } from "../../tools/pitch-dev.mjs";

const SNAP = (game) => JSON.stringify({ save: { game } });
const META = {
  engine: "4.0.0",
  setup: {
    variant: "baseball",
    teams: {
      A: { players: [{ name: "Brave Birch" }] },
      B: { players: [{ name: "Calm Cedar" }] },
    },
  },
};

async function world(options = {}) {
  const server = await startPitchServer(options);
  const api = async (path, { cookie, body, method } = {}) => {
    const res = await fetch(`${server.apiUrl}/${path}`, {
      method: method ?? (body ? "POST" : "GET"),
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    return {
      status: res.status,
      json: res.status === 204 ? null : await res.json(),
      cookie: set ? set.split(";")[0] : null,
    };
  };
  async function signIn(name) {
    const email = `${name.toLowerCase().replace(" ", "-")}@example.test`;
    await api("account/start", {
      body: { email, turnstile: "ok", newsletter: false },
    });
    const token = /#t=([A-Za-z0-9_-]+)/.exec(server.mails.at(-1).text)[1];
    const { cookie } = await api("account/verify", { body: { token } });
    await api("account/card", {
      cookie,
      method: "PUT",
      body: { name, king: "snow" },
    });
    return cookie;
  }
  const open = [];
  function connect(code) {
    const ws = new WebSocket(`${server.url}/ws?pitch=${code}`);
    open.push(ws);
    const frames = [];
    const waits = [];
    ws.on("message", (data) => {
      const f = JSON.parse(String(data));
      frames.push(f);
      for (const w of [...waits])
        if (w.match(f)) {
          waits.splice(waits.indexOf(w), 1);
          w.done(f);
        }
    });
    return {
      ws,
      frames,
      ready: new Promise((done) => ws.on("open", done)),
      send: (f) => ws.send(JSON.stringify(f)),
      next: (match) =>
        new Promise((done, fail) => {
          const timer = setTimeout(
            () => fail(new Error(`no frame; got ${JSON.stringify(frames)}`)),
            3000,
          );
          waits.push({
            match,
            done: (f) => {
              clearTimeout(timer);
              done(f);
            },
          });
        }),
    };
  }
  return {
    server,
    api,
    signIn,
    connect,
    async close() {
      for (const ws of open) ws.terminate();
      await server.close();
    },
  };
}

test("a mode's pitch: made, joined, played, left, resumed on another device, finished", async () => {
  const w = await world();
  try {
    const [a, b] = [
      await w.signIn("Brave Birch"),
      await w.signIn("Calm Cedar"),
    ];
    const make = (cookie) =>
      w.api("pitches", {
        cookie,
        body: { scene: "ballpark", mode: "invite", variant: "baseball" },
      });
    const made = await make(a);
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const { code } = made.json.pitch;

    // a device: its own member id, its account's card for this pitch
    async function sit(cookie, member, extra = { variant: "baseball" }) {
      const s = w.connect(code);
      await s.ready;
      const card = (
        await w.api("account/card-token", { cookie, body: { pitch: code } })
      ).json.card;
      const got = s.next((f) => f.t === "joined" || f.t === "error");
      s.send({ t: "join", member, rev: 3, card, ...extra });
      return { ...s, member, joined: await got };
    }
    const old = await sit(b, "older-member-id-b", {});
    assert.deepEqual([old.joined.code, old.joined.why], ["update", "variant"]);

    const one = await sit(a, "first-member-id-a");
    const two = await sit(b, "second-member-id-b");
    assert.equal(one.joined.t, "joined", JSON.stringify(one.joined));
    assert.equal(one.joined.doc.variant, "baseball");
    const doc = {
      ...two.joined.doc,
      teams: { A: [one.joined.you], B: [two.joined.you] },
      started: true,
      n: 1,
      match: {
        n: 1,
        players: { A: [{ id: one.joined.you }], B: [{ id: two.joined.you }] },
      },
    };
    const ok = (s, re) =>
      s.next((f) => (f.t === "ok" && f.re === re) || f.t === "error");
    let said = ok(one, "start");
    one.send({
      t: "start",
      id: "start-1",
      base: two.joined.v,
      n: 1,
      doc,
      meta: META,
      h: "h0",
      snap: SNAP({ phase: "batons", attacker: "A" }),
    });
    assert.equal((await said).t, "ok", JSON.stringify(await said));
    const games = async (cookie) =>
      (await w.api("account/games?variant=baseball", { cookie })).json.games;
    const until = async (fn) => {
      for (let i = 0; i < 100; i++) {
        const v = await fn();
        if (v) return v;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("never came");
    };
    const [g] = await until(async () => {
      const list = await games(b);
      return list.length ? list : null;
    });
    assert.deepEqual([g.side, g.turn, g.over], ["B", "A", false]);

    // both leave; the first comes back on another device, to the same seat
    one.ws.terminate();
    two.ws.terminate();
    await until(() => w.server.pitch(code)?.members.every?.((m) => !m.on) ?? 1);
    const again = await sit(a, "phone-member-id-a");
    assert.equal(again.joined.t, "joined", JSON.stringify(again.joined));
    assert.equal(again.joined.you, one.joined.you);
    assert.equal(again.joined.match.n, 1);
    said = ok(again, "act");
    again.send({
      t: "act",
      id: "act-1",
      n: 1,
      seq: 1,
      a: { type: "throw" },
      h: "h1",
      over: true,
      snap: SNAP({ phase: "over", winner: "A", how: "nine", attacker: "A" }),
    });
    assert.equal((await said).t, "ok", JSON.stringify(await said));
    const won = await until(async () => (await games(a)).find((x) => x.over));
    assert.deepEqual([won.won, won.how, won.actions], [true, "nine", 1]);
    assert.equal((await games(b))[0].won, false);
    // nothing of it is Kubb's
    assert.deepEqual(
      (await w.api("account/games", { cookie: a })).json.games,
      [],
    );
  } finally {
    await w.close();
  }
});

// PROTOCOL.md section 5b: no push for a lane's action, and the api has the race all the same
test("a race of lanes reaches the api when it ends", async () => {
  const w = await world({ modes: ["speed"] });
  try {
    const cookies = [
      await w.signIn("Brave Birch"),
      await w.signIn("Calm Cedar"),
    ];
    const made = await w.api("pitches", {
      cookie: cookies[0],
      body: { scene: "speedway", mode: "invite", variant: "speed" },
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const { code } = made.json.pitch;
    const page = async (cookie, member) => {
      const s = w.connect(code);
      await s.ready;
      const { card } = (
        await w.api("account/card-token", { cookie, body: { pitch: code } })
      ).json;
      const got = s.next((f) => f.t === "joined" || f.t === "error");
      s.send({
        t: "join",
        member,
        rev: 3,
        card,
        variant: "speed",
        lanes: 1,
      });
      s.joined = await got;
      assert.equal(s.joined.limits?.lanes, 16, JSON.stringify(s.joined));
      s.ask = async (f) => {
        const said = s.next((x) => x.id === f.id && x.t !== "act");
        s.send(f);
        const a = await said;
        assert.equal(a.t, "ok", JSON.stringify(a));
        return a;
      };
      return s;
    };
    const one = await page(cookies[0], "first-member-id-a");
    const two = await page(cookies[1], "second-member-id-b");
    const players = {
      A: [{ id: one.joined.you }],
      B: [{ id: two.joined.you }],
    };
    const started = await one.ask({
      t: "start",
      id: "start-1",
      base: two.joined.v,
      n: 1,
      doc: {
        ...two.joined.doc,
        teams: { A: [one.joined.you], B: [two.joined.you] },
        started: true,
        n: 1,
        match: { n: 1, players },
      },
      meta: { ...META, setup: { ...META.setup, variant: "speed" } },
      h: "h0",
      snap: JSON.stringify({ race: { phase: "race" } }),
      lanes: { A: one.joined.you, B: two.joined.you },
    });
    assert.ok(started.lanes);
    const lane = (L, k) => ({
      t: "act",
      id: `${L}-${k}`,
      n: 1,
      lane: L,
      k,
      a: { type: "throw", lane: L },
    });
    // both at once
    const places = await Promise.all([
      one.ask(lane("A", 1)),
      two.ask(lane("B", 1)),
    ]);
    assert.deepEqual(places.map((f) => f.seq).sort(), [1, 2]);
    await two.ask({
      t: "end",
      id: "end",
      n: 1,
      seq: 2,
      h: "h2",
      snap: JSON.stringify({
        race: { phase: "over", winner: "B", how: "king" },
      }),
    });
    let won;
    for (let i = 0; i < 100 && !won?.over; i++) {
      await new Promise((r) => setTimeout(r, 10));
      const { json } = await w.api("account/games?variant=speed", {
        cookie: cookies[1],
      });
      won = json.games[0];
    }
    assert.deepEqual(
      [won.over, won.won, won.how, won.actions],
      [true, true, "king", 2],
    );
  } finally {
    await w.close();
  }
});

test("`modes` flags every account of the stand-in", async () => {
  const w = await world({ modes: ["power"] });
  try {
    const cookie = await w.signIn("Brave Birch");
    const { json } = await w.api("account", { cookie });
    assert.deepEqual(json.account.modes, ["power"]);
  } finally {
    await w.close();
  }
});

test("loopback guest policy stays separate from private access", async () => {
  const w = await world({
    modes: ["power"],
    publicModes: ["baseball", "speed"],
    disabledModes: ["speed"],
  });
  try {
    const response = await w.api("modes");
    assert.deepEqual(response.json, {
      engine: "4.1",
      public: ["baseball"],
      disabled: ["speed"],
      beta: ["power"],
    });
    const cookie = await w.signIn("Brave Birch");
    const res = await fetch(`${w.server.apiUrl}/account`, {
      headers: { cookie, "x-throwing-wood-modes": "4.1" },
    });
    assert.deepEqual((await res.json()).account.modes, ["baseball", "power"]);
  } finally {
    await w.close();
  }
});

test("a guest's pitch in a mode: its display opens it, a guest and an account play", async () => {
  const w = await world();
  try {
    const made = await w.api("pitches", {
      body: { quick: true, variant: "power" },
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const { code, scene, quick, mine, variant } = made.json.pitch;
    assert.deepEqual(
      [scene, quick, mine, variant],
      ["forge", true, false, "power"],
    );
    const read = await w.api(`pitch/${code}?variant=any`);
    assert.deepEqual(
      [read.json.pitch.variant, read.json.pitch.mine],
      ["power", false],
    );
    const sit = async (member, extra = {}) => {
      const s = w.connect(code);
      await s.ready;
      const got = s.next((f) => f.t === "joined" || f.t === "error");
      s.send({ t: "join", member, rev: 3, variant: "power", ...extra });
      const joined = await got;
      assert.equal(joined.t, "joined", JSON.stringify(joined));
      return { ...s, joined };
    };
    const tv = await sit("display-member-id", {
      role: "observer",
      create: true,
    });
    assert.equal(tv.joined.host, null);
    const guest = await sit("guest-member-id-a");
    assert.equal(guest.joined.host, "guest-member-id-a");
    assert.equal(guest.joined.doc.settings.scene, "forge");
    const cookie = await w.signIn("Calm Cedar");
    const { card } = (
      await w.api("account/card-token", { cookie, body: { pitch: code } })
    ).json;
    const account = await sit("account-member-id", { card });
    assert.equal(account.joined.card.taken, true);
    const ask = async (f, re) => {
      const said = guest.next(
        (x) => (x.t === "ok" && x.re === re) || x.t === "error",
      );
      guest.send({ t: re, id: re, n: 1, ...f });
      assert.equal((await said).t, "ok", JSON.stringify(await said));
    };
    const over = tv.next((f) => f.t === "act");
    await ask(
      {
        base: account.joined.v,
        doc: {
          ...account.joined.doc,
          teams: { A: ["guest-member-id-a"], B: ["account-member-id"] },
          started: true,
          n: 1,
          match: {
            n: 1,
            players: {
              A: [{ id: "guest-member-id-a" }],
              B: [{ id: "account-member-id" }],
            },
          },
        },
        meta: { ...META, setup: { ...META.setup, variant: "power" } },
        h: "h0",
        snap: SNAP({ phase: "batons", attacker: "A" }),
      },
      "start",
    );
    await ask(
      {
        seq: 1,
        a: { type: "throw" },
        h: "h1",
        over: true,
        snap: SNAP({ phase: "over", winner: "B", how: "king", attacker: "A" }),
      },
      "act",
    );
    assert.equal((await over).seq, 1);
    let game;
    for (let i = 0; i < 100 && !game?.over; i++) {
      await new Promise((done) => setTimeout(done, 10));
      const { json } = await w.api("account/games?variant=power", { cookie });
      game = json.games[0];
    }
    assert.deepEqual([game.over, game.won, game.side], [true, true, "B"]);
    // the guest by the name the match had, on nobody's list
    assert.deepEqual(game.vs, [
      { name: "Brave Birch", king: null, tag: null, bot: null, gone: false },
    ]);
    assert.equal(game.pitch.code, code);
  } finally {
    await w.close();
  }
});

test("a guest's Kubb pitch: its display opens it, the first player hosts in the record's scene", async () => {
  const w = await world();
  try {
    const made = await w.api("pitches", {
      body: { quick: true, scene: "beach" },
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const { code, quick, mine, variant } = made.json.pitch;
    assert.deepEqual([quick, mine, variant], [true, false, undefined]);
    const sit = async (member, extra = {}) => {
      const s = w.connect(code);
      await s.ready;
      const got = s.next((f) => f.t === "joined" || f.t === "error");
      s.send({ t: "join", member, rev: 3, ...extra });
      return { ...s, joined: await got };
    };
    const early = await sit("other-observer-id", { role: "observer" });
    assert.equal(early.joined.code, "no-pitch");
    const tv = await sit("display-member-id", {
      role: "observer",
      create: true,
    });
    assert.equal(tv.joined.t, "joined", JSON.stringify(tv.joined));
    assert.deepEqual([tv.joined.host, tv.joined.doc], [null, null]);
    const lobby = tv.next((f) => f.t === "doc");
    const host = tv.next((f) => f.t === "member" && f.host);
    const guest = await sit("guest-member-id-a", {
      role: "player",
      create: true,
    });
    assert.equal(guest.joined.host, "guest-member-id-a");
    assert.equal(guest.joined.doc.settings.scene, "beach");
    assert.equal((await lobby).doc.settings.scene, "beach");
    assert.equal((await host).host, "guest-member-id-a");
  } finally {
    await w.close();
  }
});
