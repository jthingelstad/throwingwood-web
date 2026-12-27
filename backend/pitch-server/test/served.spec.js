// A match the server plays (docs/SERVER-GAMES.md) on the real object: the engine in
// workerd, its timer, and the match after the object is evicted.
import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { games, SERVES } from "../src/engine.ts";
import { join, member, newCode, startMsg } from "./helpers.js";

it("the server throws for its computer, on time, before and after an eviction", async () => {
  const engine = games.open(SERVES);
  engine.call("new", {
    mode: "match",
    seed: 3,
    first: "B",
    cpu: "both",
    start: { year: 2026, month: 12, day: 27, hour: 12, min: 0 },
    teams: {
      A: { name: "Club Bot 2", players: [{ name: "Club Bot 2" }] },
      B: { name: "Club Bot", players: [{ name: "Club Bot" }] },
    },
  });
  const { snap, hash } = engine.call("snapshotWithHash");
  engine.close();
  const code = newCode();
  const anna = await join(code, "anna", { rev: 3 });
  anna.send({
    ...startMsg(1, anna.joined.v),
    doc: { ...anna.joined.doc, started: true, n: 1 },
    h: hash,
    snap,
    meta: { engine: SERVES, setup: { seed: 3 } },
  });
  const ok = await anna.next((f) => f.t === "ok" || f.t === "error");
  expect(ok.served, JSON.stringify(ok)).toBe(true);
  const first = await anna.next((f) => f.t === "act", 8000);
  expect(first.seq).toBe(1);
  // (its pace: 2.3 seconds before a throw, never the alarm's slow minute)
  expect(first.ts - ok.ts).toBeGreaterThanOrEqual(2000);
  expect(first.ts - ok.ts).toBeLessThan(4000);
  // (its timer keeps it awake; without one, as after a restart, the alarm goes on)
  const pitch = env.PITCH.get(env.PITCH.idFromName(code));
  await runInDurableObject(pitch, (p) => {
    expect(p.soon).not.toBe(null);
    clearTimeout(p.soon);
  });
  await evictDurableObject(pitch);
  const second = await anna.next((f) => f.t === "act", 15000);
  expect(second.seq).toBe(2);
  // whoever joins has the server's own snapshot
  const bert = await join(code, "bert", { rev: 3 });
  expect(bert.joined.match.served).toBe(true);
  expect(bert.joined.match.h).toBe(second.h);
  expect(bert.joined.match.seq).toBe(2);
  expect(member("anna")).toBe(anna.joined.you);
}, 40000);
