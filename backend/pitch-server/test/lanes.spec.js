// A race of lanes (PROTOCOL.md section 5b) on the real object: its actions, their order
// and its end, read back from SQLite after the object is evicted.
import { env } from "cloudflare:workers";
import { evictDurableObject } from "cloudflare:test";
import { expect, it, vi } from "vitest";
import { CARD, signCard } from "../card.mjs";
import { CARD_TEST_KEY } from "./receiver.mjs";
import {
  join,
  member,
  newCode,
  receiverGet,
  receiverPost,
  startMsg,
  waitUntil,
} from "./helpers.js";

// Every mode open, whatever the live policy has paused: a pause fails no test of a race.
vi.mock("../mode-policy.mjs", async (original) => {
  const real = await original();
  const { VARIANTS } = await import("../variants.mjs");
  return { ...real, MODE_POLICY: real.modePolicy({ publicModes: VARIANTS }) };
});

const card = (acct) => {
  const now = Math.floor(Date.now() / 1000);
  return signCard(
    {
      acct,
      name: "Brave Birch",
      king: "snow",
      iat: now,
      exp: now + CARD.ttl,
      m: ["speed"],
    },
    CARD_TEST_KEY,
  );
};
const lane = (L, k) => ({
  t: "act",
  id: `${L}-${k}`,
  n: 1,
  lane: L,
  k,
  a: { type: "throw", lane: L },
});

it("a race of lanes keeps its order, its counts and its end through an eviction", async () => {
  const code = newCode();
  await receiverPost("/control", {
    recordPitch: code,
    record: {
      name: null,
      scene: "speedway",
      open: false,
      fixed: true,
      quick: false,
      opened: null,
      faded: false,
      pin: null,
      variant: "speed",
    },
  });
  const page = { rev: 3, variant: "speed", lanes: 1 };
  const evict = () =>
    evictDurableObject(env.PITCH.get(env.PITCH.idFromName(code)));
  const anna = await join(code, "anna", {
    ...page,
    card: card("A".repeat(16)),
  });
  const bert = await join(code, "bert", {
    ...page,
    card: card("B".repeat(16)),
  });
  expect(anna.joined.limits.lanes).toBe(16);
  const lanes = { A: member("anna"), B: member("bert") };
  anna.send({
    ...startMsg(1, anna.joined.v),
    doc: {
      ...anna.joined.doc,
      match: { players: { A: [{ id: lanes.A }], B: [{ id: lanes.B }] } },
    },
    lanes,
  });
  const ok = await anna.next((f) => f.t === "ok" || f.t === "error");
  expect(ok.lanes).toEqual(lanes);

  anna.send(lane("A", 1));
  bert.send(lane("B", 1));
  const place = async (c, id) => (await c.next((f) => f.id === id)).seq;
  expect([await place(anna, "A-1"), await place(bert, "B-1")].sort()).toEqual([
    1, 2,
  ]);
  await evict();
  bert.send(lane("B", 2));
  expect(await place(bert, "B-2")).toBe(3);
  bert.send(lane("B", 2)); // again
  expect((await bert.next((f) => f.dup)).seq).toBe(3);

  bert.send({ t: "end", id: "e", n: 1, seq: 3, h: "end", snap: "last" });
  expect((await bert.next((f) => f.re === "end")).t).toBe("ok");
  expect((await anna.next((f) => f.t === "end")).h).toBe("end");
  await evict();
  const cara = await join(code, "cara", {
    ...page,
    card: card("C".repeat(16)),
  });
  expect(cara.joined.match).toMatchObject({
    seq: 3,
    over: true,
    h: "end",
    snap: "last",
    lanes,
    k: { A: 1, B: 2 },
  });
  const log = await cara.next((f) => f.t === "log");
  expect(log.acts.map((e) => [e.seq, e.h, e.over])).toEqual([
    [1, undefined, undefined],
    [2, undefined, undefined],
    [3, "end", true],
  ]);
  const topics = await waitUntil(async () => {
    const got = await receiverGet(`/received?pitch=${code}`);
    const t = got.attempts.map((a) => a.topic);
    return t.includes("keep") && t;
  });
  expect(topics.filter((t) => t === "act").length).toBe(1);
});
