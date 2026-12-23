// Kubb 99's tips (src/modes/speed/many-tips.js): each once, when it first matters.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TIP_MS, makeTips } from "../../src/modes/speed/many-tips.js";

const kept = () => {
  const all = {};
  return {
    all,
    get: (k, other) => all[k] ?? other,
    set: (k, v) => (all[k] = v),
  };
};
const view = (mine = {}, many = {}) => ({
  lane: "A",
  many: { fieldMax: 5, cracksOut: 3, landMax: 2, attacks: [], ...many },
  lanes: { A: { left: 5, cracks: 0, field: [], ...mine }, B: { left: 5 } },
});
// the words at each of `ms` of frames, 50 ms apart
const run = (tips, v, ms, clock, free = true) => {
  const said = [];
  for (let t = 0; t < ms; t += 50)
    said.push(tips.at(v, "A", 1e9, (clock.now += 50), free));
  return [...new Set(said)];
};
const sent = { attacks: [{ from: "A", to: "B", n: 1, at: 5 }] };

test("the aim first, then nothing until something matters, and never again", () => {
  const store = kept();
  const clock = { now: 0 };
  const tips = makeTips(store);
  assert.deepEqual(run(tips, view(), TIP_MS + 500, clock), [
    "Last one standing wins.",
    "",
  ]);
  assert.match(run(tips, view({}, sent), 500, clock)[0], /goes to a rival/);
  run(tips, view({}, sent), TIP_MS, clock);
  assert.match(
    run(tips, view({ incoming: 2 }, sent), 500, clock)[0],
    /coming to you/,
  );
  run(tips, view({ incoming: 2 }, sent), TIP_MS, clock);
  assert.match(
    run(tips, view({ cracks: 1 }, sent), 500, clock)[0],
    /cracks your pitch\. 3 cracks and you are out/,
  );
  run(tips, view({ cracks: 1 }, sent), TIP_MS, clock);
  // the next game, on the same browser
  assert.deepEqual(
    run(makeTips(store), view({ cracks: 1, incoming: 2 }, sent), 9000, clock),
    [""],
  );
});

test("a full field is told of before it cracks, over what matters less", () => {
  const clock = { now: 0 };
  const tips = makeTips(kept());
  run(tips, view(), 2500, clock);
  const field = [1, 2, 3, 4].map((id) => ({ id, from: "B" }));
  assert.match(
    run(tips, view({ field, incoming: 1 }, sent), 100, clock).at(-1),
    /One kubb too many/,
  );
});

test("a tip nobody had time to read comes again; its time stands still while covered", () => {
  const store = kept();
  const clock = { now: 0 };
  const tips = makeTips(store);
  run(tips, view(), 1000, clock);
  assert.deepEqual(run(tips, view(), 9000, clock, false), [""]);
  assert.equal(store.all["tips:many"], undefined);
  assert.deepEqual(run(tips, view(), 500, clock), ["Last one standing wins."]);
});

test("none for a watcher, or once out", () => {
  const tips = makeTips(kept());
  assert.equal(tips.at(view(), null, 0, 50, true), "");
  assert.equal(tips.at(view({ out: "cracked" }), "A", 0, 100, true), "");
});
