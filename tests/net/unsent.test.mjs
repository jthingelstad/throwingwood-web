// This player's unanswered actions, kept on the device (src/net/unsent.ts) and taken up by
// the next page (PitchClient.takeUnsent), against the pitch core over real sockets.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startPitchServer } from "../../tools/pitch-dev.mjs";
import {
  connect,
  makePitchCode,
  pitchIdentity,
} from "../../src/net/pitch-client.ts";
import { unsentStore } from "../../src/net/unsent.ts";

let server;
before(async () => {
  server = await startPitchServer();
});
after(async () => {
  await server?.close();
});

function memory() {
  const map = new Map();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

const act = (seq, h = `h${seq}`, n = 1) => ({
  n,
  seq,
  a: { type: "throw", seq },
  h,
  snap: `snap-${seq}`,
});
const page = async (code, storage = memory(), name = "hanna") => {
  const c = connect({
    url: server.url,
    pitch: code,
    identity: pitchIdentity(code, { storage }),
    me: { name },
    unsent: unsentStore(code, { storage }),
  });
  await c.ready;
  return c;
};
const until = async (fn) => {
  for (let i = 0; i < 300 && !fn(); i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.ok(fn());
};
const starts = (c, n = 1) =>
  c.start({ doc: { started: true }, n, h: "h0", snap: "s0", meta: {} });
// The line goes, and stays down; what is made then is on the device alone.
const cut = (c) => {
  c.dial = () => {};
  c.ws.close();
  return until(() => !c.joined);
};
const kept = (storage) => {
  const v = [...storage.map].find(([k]) => k.startsWith("kubb.unsent."));
  return v ? JSON.parse(v[1]).list : [];
};

test("an action is on the device as it is committed, and off once it is answered", async () => {
  const storage = memory();
  const code = makePitchCode();
  const a = await page(code, storage);
  await starts(a);
  a.act(act(1));
  assert.deepEqual(
    kept(storage).map(({ seq, h, a: x }) => [seq, h, x]),
    [[1, "h1", { type: "throw", seq: 1 }]],
  );
  await until(() => !a.pending.length);
  assert.deepEqual(kept(storage), []);
  a.close();
});

test("the next page has what the last could not send, where nobody has acted since", async () => {
  const storage = memory();
  const code = makePitchCode();
  const a = await page(code, storage);
  await starts(a);
  await cut(a);
  a.act(act(1));
  a.act(act(2));
  a.close();
  const back = await page(code, storage);
  assert.equal(server.pitch(code).match.seq, 0, "the game plays it first");
  assert.equal(kept(storage).length, 2, "kept until then");
  assert.deepEqual(back.leftFor(1), [
    { seq: 1, a: { type: "throw", seq: 1 }, h: "h1" },
    { seq: 2, a: { type: "throw", seq: 2 }, h: "h2" },
  ]);
  assert.deepEqual(back.leftFor(1), [], "once");
  back.act(act(1));
  await until(() => server.pitch(code).match.seq === 1);
  back.close();
});

test("the pitch has the first of three already: the next page has the other two", async () => {
  const storage = memory();
  const code = makePitchCode();
  const a = await page(code, storage);
  await starts(a);
  await cut(a);
  for (const seq of [1, 2, 3]) a.act(act(seq));
  // the line is back, and the page is gone before it hears that the first was taken
  a.onOk = () => {};
  delete a.dial;
  a.dial();
  await until(() => server.pitch(code).match.seq === 1);
  a.close();
  assert.equal(kept(storage).length, 3);
  const back = await page(code, storage);
  assert.deepEqual(
    back.leftFor(1).map(({ seq, h }) => [seq, h]),
    [
      [2, "h2"],
      [3, "h3"],
    ],
  );
  back.close();
});

test("where another's action stands in the place of one kept, none after it is taken", async () => {
  const storage = memory();
  const code = makePitchCode();
  const a = await page(code, storage);
  const b = await page(code, memory(), "bruno");
  await starts(a);
  await until(() => b.match?.n === 1);
  await cut(a);
  for (const seq of [1, 2, 3]) a.act(act(seq));
  a.close();
  b.act(act(1, "theirs"));
  await until(() => server.pitch(code).match.seq === 1);
  const back = await page(code, storage);
  assert.deepEqual(back.leftFor(1), []);
  assert.deepEqual(kept(storage), []);
  back.close();
  b.close();
});

test("one the match has gone on from is dropped: another's action, the next match", async () => {
  const storage = memory();
  const code = makePitchCode();
  const a = await page(code, storage);
  const b = await page(code, memory(), "bruno");
  await starts(a);
  await until(() => b.match?.n === 1);
  await cut(a);
  a.act(act(1));
  a.close();
  b.act(act(1, "theirs"));
  await until(() => server.pitch(code).match.seq === 1);
  let back = await page(code, storage);
  assert.deepEqual(back.leftFor(1), []);
  assert.deepEqual(kept(storage), []);

  await cut(back);
  back.act(act(2));
  back.close();
  assert.equal(kept(storage).length, 1);
  back = await page(code, storage);
  assert.equal(back.leftFor(1).length, 1, "the same match: still good");
  await cut(back);
  back.act(act(2));
  back.close();
  // the next match begins meanwhile (the same member's, on a page that keeps nothing)
  const other = memory();
  for (const [k, v] of storage.map)
    if (!k.startsWith("kubb.unsent.")) other.setItem(k, v);
  const host = await page(code, other);
  await host.update((d) => ({ ...d, started: false }));
  await starts(host, 2);
  host.close();
  const later = await page(code, storage);
  assert.deepEqual(later.leftFor(2), []);
  assert.deepEqual(later.leftFor(1), []);
  later.close();
  b.close();
});

test("another member's, and one of a month ago, are not taken", () => {
  const storage = memory();
  let t = 0;
  const now = () => t;
  const s = unsentStore("k7m2qx4p", { storage, now });
  s.put("ann", 1, [{ id: "a1", seq: 1, a: {}, h: "h1" }]);
  assert.equal(s.read().member, "ann");
  t = 31 * 24 * 3600 * 1000;
  assert.equal(s.read(), null);
  s.prune();
  assert.equal(storage.length, 0);
});
