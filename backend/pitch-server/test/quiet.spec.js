// A connection gone quiet (PROTOCOL.md section 4) on the real object: the runtime's own
// answers to `ping` are what it goes by, across an eviction.
import { env } from "cloudflare:workers";
import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { expect, it } from "vitest";
import { join, member, newCode, waitUntil } from "./helpers.js";

it("a member with no ping for 45 s is away; one that pinged stays", async () => {
  const code = newCode();
  const stub = env.PITCH.get(env.PITCH.idFromName(code));
  const at = (ms) =>
    runInDurableObject(stub, (inst) => {
      inst.clock = () => Date.now() + ms;
    });
  const anna = await join(code, "anna", { pings: 20 });
  const bert = await join(code, "bert", { pings: 20 });
  const cleo = await join(code, "cleo"); // a client that says nothing of its pings
  await evictDurableObject(stub);
  // heard from since: the runtime answers without the object
  await new Promise((r) => setTimeout(r, 1500));
  bert.send("ping");
  await bert.next((f) => f.t === "PONG");
  await at(42_000);
  await runDurableObjectAlarm(stub);
  expect(anna.closed).toBeNull();
  await at(44_000);
  await runDurableObjectAlarm(stub);
  await waitUntil(() => anna.closed);
  expect(anna.closed.code).toBe(4004);
  const said = await bert.next(
    (f) => f.t === "member" && f.member.id === member("anna"),
  );
  expect(said.member.connected).toBe(false);
  expect(bert.closed).toBeNull();
  expect(cleo.closed).toBeNull();
  // back as itself
  const back = await join(code, "anna", { pings: 20 });
  expect(back.joined.host).toBe(member("anna"));
  for (const c of [bert, cleo, back]) c.close();
});
