// What a pitch does when its storage fails: nothing is told that is not kept, and what
// was not kept is taken when it comes again.
import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { actMsg, join, newCode, startMsg, waitUntil } from "./helpers.js";

const stub = (code) => env.PITCH.get(env.PITCH.idFromName(code));

async function started() {
  const code = newCode();
  const a = await join(code, "anna");
  const b = await join(code, "bert");
  a.send(startMsg(1));
  await a.next((f) => f.t === "ok" && f.re === "start");
  await b.next((f) => f.t === "start");
  return { code, a, b };
}

it("an action whose write failed is not there: everybody joins again, and it counts once", async () => {
  const { code, a, b } = await started();
  await runInDurableObject(stub(code), (p) => {
    const { persist } = p;
    p.persist = (e) => {
      if (!e.acts?.length) return persist.call(p, e);
      p.persist = persist;
      // half of it goes in, and the rest does not
      p.ctx.storage.transactionSync(() => {
        p.sql.exec("DELETE FROM records");
        throw new Error("the write failed");
      });
    };
  });
  a.send(actMsg(1));
  await waitUntil(() => a.closed && b.closed);
  expect([a.closed.code, b.closed.code]).toEqual([1012, 1012]);
  expect(a.inbox.some((f) => f.t === "ok")).toBe(false);
  expect(b.inbox.some((f) => f.t === "act")).toBe(false);

  const a2 = await join(code, "anna", { v: 1, n: 1, seq: 0 });
  const b2 = await join(code, "bert", { v: 1, n: 1, seq: 0 });
  expect(b2.joined.match).toMatchObject({ n: 1, seq: 0 });
  a2.send(actMsg(1));
  const ok = await a2.next((f) => f.t === "ok" && f.re === "act");
  expect([ok.seq, ok.dup ?? false]).toEqual([1, false]);
  expect((await b2.next((f) => f.t === "act")).seq).toBe(1);
  await evictDurableObject(stub(code));
  const c = await join(code, "cleo");
  expect(c.joined.match.seq).toBe(1);
});

it("a pitch whose rows could not be read either is read again for the next connection", async () => {
  const { code, a, b } = await started();
  await runInDurableObject(stub(code), (p) => {
    const { persist, readStored } = p;
    p.persist = (e) => {
      if (!e.acts?.length) return persist.call(p, e);
      p.persist = persist;
      throw new Error("the write failed");
    };
    p.readStored = () => {
      p.readStored = readStored;
      throw new Error("the read failed");
    };
  });
  a.send(actMsg(1));
  await waitUntil(() => a.closed && b.closed);
  const a2 = await join(code, "anna");
  expect(a2.joined.match).toMatchObject({ n: 1, seq: 0 });
});

it("what fell due while nobody was there and was not kept is not there for the next connection", async () => {
  const { code, a, b } = await started();
  a.send(actMsg(1));
  await a.next((f) => f.t === "ok" && f.re === "act");
  a.close();
  b.close();
  await evictDurableObject(stub(code));
  const seen = await runInDurableObject(stub(code), (p) => {
    const { apply } = p;
    p.state = null;
    p.apply = () => {
      p.apply = apply;
      throw new Error("the write failed");
    };
    let threw = false;
    try {
      p.build(code, p.readStored(), []);
    } catch {
      threw = true;
    }
    return [threw, p.state];
  });
  expect(seen).toEqual([true, null]);
  const c = await join(code, "anna");
  expect(c.joined.match).toMatchObject({ n: 1, seq: 1 });
});

it("a pitch that cannot be read for a while is tried again by its alarm, with nobody there", async () => {
  const { code, a, b } = await started();
  await runInDurableObject(stub(code), (p) => {
    const { persist } = p;
    p.persist = (e) => {
      if (!e.acts?.length) return persist.call(p, e);
      p.persist = persist;
      throw new Error("the write failed");
    };
    p.readStored = () => {
      throw new Error("the read failed");
    };
  });
  a.send(actMsg(1));
  await waitUntil(() => a.closed && b.closed);
  const look = () =>
    runInDurableObject(stub(code), async (p, state) => [
      !!p.state,
      (await state.storage.getAlarm()) - Date.now(),
    ]);
  await waitUntil(async () => (await look())[1] > 20_000);
  // it rings, and the storage is still away
  await runInDurableObject(stub(code), async (p, state) => {
    await state.storage.deleteAlarm();
    await p.onAlarm();
  });
  const [there, wait] = await look();
  expect(there).toBe(false);
  expect(wait).toBeGreaterThan(20_000);
  // and back
  const back = await runInDurableObject(stub(code), async (p) => {
    delete p.readStored;
    await p.onAlarm();
    return p.state?.pitch?.match?.n ?? !!p.state;
  });
  expect(back).toBeTruthy();
});

it("an alarm that could not be set is set a moment later", async () => {
  const { code } = await started();
  const wanted = await runInDurableObject(stub(code), async (p, state) => {
    await state.storage.deleteAlarm();
    const { setAlarm } = state.storage;
    let fails = 1;
    state.storage.setAlarm = (at) =>
      fails-- > 0
        ? Promise.reject(new Error("no alarm"))
        : setAlarm.call(state.storage, at);
    p.alarmSet = null;
    p.coreAlarm = Date.now() + 60_000;
    p.syncAlarm();
    return p.coreAlarm;
  });
  await waitUntil(() =>
    runInDurableObject(
      stub(code),
      async (_p, state) => (await state.storage.getAlarm()) === wanted,
    ),
  );
});
