// What a mode's end screen says a game paid (src/modes/paid.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PAID_ASKS,
  PAID_WORDS,
  guestLine,
  paidFor,
  paidLine,
  sentLine,
} from "../../src/modes/paid.ts";
import { byTest, fakeDom } from "../ui/fake-dom.mjs";

const game = { variant: "two", code: "k7m2qx4p", n: 2 };
const row = (chips, over = {}) => ({
  n: 2,
  pitch: { code: "k7m2qx4p" },
  chips,
  ...over,
});
function api(...answers) {
  const asked = [];
  return {
    asked,
    modeGames: async (...a) => {
      asked.push(a);
      const r = answers[Math.min(asked.length, answers.length) - 1];
      if (r instanceof Error) throw r;
      return r;
    },
  };
}
const pause = async () => {};

test("asks until this game has been checked, past a failure and other games", async () => {
  const other = [row(9, { n: 1 }), row(8, { pitch: { code: "other" } })];
  const away = new Error("away");
  const a = api(away, away, other, other, [...other, row(null)], [row(40)]);
  assert.equal((await paidFor(a, game, { pause })).chips, 40);
  // the newest page, then every page while the game is not on it
  assert.deepEqual(
    a.asked.map(([, opts]) => opts?.pages ?? "all"),
    [1, "all", 1, "all", 1, 1],
  );
});

test("one match is asked for by itself, by its pitch and number or its id", async () => {
  const asked = [];
  const answers = [new Error("away"), null, row(null), row(40)];
  const a = {
    modeGame: async (which) => {
      asked.push(which);
      const r = answers.shift();
      if (r instanceof Error) throw r;
      return r;
    },
    modeGames: () => assert.fail("no list is read"),
  };
  assert.equal((await paidFor(a, game, { pause })).chips, 40);
  assert.equal(asked.length, 4);
  assert.deepEqual(asked[0], { variant: "two", pitch: "k7m2qx4p", n: 2 });
  answers.push(row(3));
  await paidFor(a, { variant: "two", id: "s1" }, { pause });
  assert.deepEqual(asked.at(-1), { variant: "two", id: "s1" });
});

test("an api from before that call is asked for the list, and not for the match again", async () => {
  let tried = 0;
  const a = {
    ...api([row(null)], [row(40)]),
    modeGame: async () => {
      tried++;
      throw Object.assign(new Error("no"), { status: 404 });
    },
  };
  assert.equal((await paidFor(a, game, { pause })).chips, 40);
  assert.equal(tried, 1);
});

test("a game that paid nothing is an answer; one never checked is none", async () => {
  assert.equal((await paidFor(api([row(0)]), game, { pause })).chips, 0);
  const never = api([row(null)]);
  assert.equal(await paidFor(never, game, { pause }), null);
  assert.equal(never.asked.length, PAID_ASKS.length);
});

test("nothing more is asked once the end screen has gone", async () => {
  const a = api([row(null)]);
  assert.equal(
    await paidFor(a, game, { pause, live: () => a.asked.length < 1 }),
    null,
  );
  assert.equal(a.asked.length, 1);
});

test("a game the rules changed under is an answer of its own, before its chips", async () => {
  const old = api([row(null, { old: true, checked: null })]);
  assert.equal((await paidFor(old, game, { pause })).old, true);
});

// sentLine's words, drawn in the small stand-in DOM (tests/ui/fake-dom.mjs)
async function sentSays(rows) {
  fakeDom();
  const el = sentLine(
    api(rows),
    "two",
    Promise.resolve({ ok: true, id: "g1" }),
    { pause },
  );
  el.isConnected = true; // on the end screen
  for (let i = 0; i < 20 && el.textContent === PAID_WORDS.checking; i++)
    await new Promise((r) => setTimeout(r, 0));
  return el.textContent;
}

test("the end screen says the rules changed, or that nothing was paid", async () => {
  const old = await sentSays([{ id: "g1", chips: 0, old: true }]);
  assert.equal(
    old,
    "The rules changed after this game began, so it pays no chips.",
  );
  assert.equal(
    await sentSays([{ id: "g1", chips: 0 }]),
    "No chips for this one.",
  );
});

test("a game's badges are asked for once more when its chips come first", async () => {
  const badges = [{ id: "boom", level: "club" }];
  const late = api([row(40, { badges: null })], [row(40, { badges })]);
  assert.deepEqual((await paidFor(late, game, { pause })).badges, badges);
  // never counted: the chips are not kept waiting for them
  const never = api([row(40, { badges: null })]);
  assert.equal((await paidFor(never, game, { pause })).chips, 40);
  assert.equal(never.asked.length, 2);
});

test("the end screen shows the badge levels a game brought, by the api's list", async () => {
  fakeDom();
  const list = {
    badges: [
      {
        id: "boom",
        name: "Boom",
        icon: "/art/modes/boom-{level}-{size}.png",
        levels: {},
      },
    ],
  };
  const shown = async (badges, modeBadges) => {
    const a = { ...api([row(40, { badges })]), modeBadges };
    const el = paidLine(a, game, { pause });
    el.isConnected = true;
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    return el;
  };
  const brought = [
    { id: "boom", level: "club" },
    { id: "unknown", level: "pro" },
  ];
  const el = await shown(brought, async () => list);
  assert.match(el.textContent, /\+40 chips.*New badge levels1BoomClub$/);
  const none = async () => {
    throw new Error("not asked for");
  };
  for (const [badges, ask] of [
    [[], none],
    [undefined, none],
    [
      brought,
      async () => {
        throw new Error("away");
      },
    ],
  ])
    assert.equal((await shown(badges, ask)).textContent, "+40 chips");
});

test("a pitch's line says it is counting to somebody who played, then what it found", async () => {
  fakeDom();
  const say = async (answers, opts) => {
    let go;
    const gate = new Promise((r) => (go = r));
    const el = paidLine(api(...answers), game, { pause: () => gate, ...opts });
    el.isConnected = true;
    const first = el.hidden ? null : el.textContent;
    go();
    for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
    return [first, el.hidden ? null : el.textContent];
  };
  const played = { played: true };
  const { checking, none, later } = PAID_WORDS;
  assert.deepEqual(await say([[row(40)]], played), [checking, "+40 chips"]);
  assert.deepEqual(await say([[row(0)]], played), [checking, none]);
  assert.deepEqual(await say([[row(null)]], played), [checking, later]);
  // somebody who only watched is told nothing
  assert.deepEqual(await say([[row(null)]], {}), [null, null]);
});

const settle = () => new Promise((done) => setTimeout(done));
test("a guest is asked to sign in, and the game then goes to the account", async () => {
  let yes = false;
  let sent = 0;
  const el = guestLine({
    signIn: async () => yes,
    send: () => (sent++, "kept"),
    line: (kept) => Object.assign(document.createElement("p"), { kept }),
  });
  assert.match(el.textContent, new RegExp(PAID_WORDS.keep));
  const go = byTest(el, "end-signin");
  go.dispatch("click");
  await settle();
  // the sheet closed: the strip stays, and nothing is sent
  assert.deepEqual([sent, go.disabled], [0, false]);
  yes = true;
  go.dispatch("click");
  await settle();
  assert.equal(sent, 1);
  assert.equal(el.children[0].kept, "kept");
});

test("a game that cannot be sent is never promised", async () => {
  const el = guestLine({ signIn: async () => true, line: () => null });
  assert.match(el.textContent, new RegExp(PAID_WORDS.next));
  assert.doesNotMatch(el.textContent, new RegExp(PAID_WORDS.keep));
  byTest(el, "end-signin").dispatch("click");
  await settle();
  assert.equal(el.hidden, true);
});
