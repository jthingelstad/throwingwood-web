#!/usr/bin/env node
// An account without modes sees no mode: on Home, in the api's answers and through a link
// to a mode's game or pitch (tools/abuse/README.md).
import { startWorld } from "./world.mjs";

const NAMES = /baseball|power kubb|speed kubb|king race|kubb 99/i;
const world = await startWorld({ build: !process.argv.includes("--no-build") });
let wrong = 0;
const say = (ok, what, more = "") => {
  if (!ok) wrong++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what} ${more}`);
};
const settled = async (p) => {
  await p.page.waitForLoadState("load");
  await p.page.waitForTimeout(3500);
  return p.page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
};
const p = await world.player("Cy Oak", { modes: [], seed: 5 });
const q = await world.player("Dee Elm", { seed: 6 });

const me = await p.api("account");
say(
  me.status === 200 && !me.json.account.modes?.length,
  "the account names no mode",
  JSON.stringify(me.json.account.modes),
);
for (const call of [
  "account/chips?variant=power",
  "account/games?variant=power",
  "account/badges?variant=any",
  "account/games",
  "account/badges",
  "account/chips",
]) {
  const r = await p.api(call);
  const text = JSON.stringify(r.json);
  say(!NAMES.test(text), `${call} ${r.status}`, text.slice(0, 160));
}
// the same page does show one to a player who has them, or this proves nothing
await q.go(`/play/?${q.query}`);
await settled(q);
say(
  (await q.page.locator("[data-test=mode-now]").count()) === 1,
  "/play/ shows a mode to a player with them",
);
for (const to of ["/play/", "/settings/", "/changelog/"]) {
  await p.go(`${to}${to.includes("?") ? "&" : "?"}${p.query}`);
  const text = await settled(p);
  const now = await p.page.locator("[data-test=mode-now]").count();
  const at = NAMES.exec(text);
  say(
    !now && !at,
    `${to} shows no mode`,
    at ? `"${text.slice(Math.max(0, at.index - 60), at.index + 60)}"` : "",
  );
}
for (const [v, g] of [
  ["baseball", ""],
  ["power", ""],
  ["speed", "&game=kingrace"],
  ["speed", "&game=many"],
]) {
  await p.go(`/p/k7m2qx4p?solo=1&play=1&variant=${v}${g}&${p.query}`);
  const text = await settled(p);
  const variant = await p.page.evaluate(
    () => window.__kubb?.game?.need?.variant?.id ?? null,
  );
  say(
    !variant && !NAMES.test(text),
    `${v}${g} from a link stays shut`,
    `"${text.slice(0, 140)}"`,
  );
}
await q.go(`/p/?make=1&variant=power&${q.query}`);
const code = await (
  await q.page.waitForFunction(() => window.__kubb?.pitch?.record?.code, null, {
    timeout: 60000,
  })
).jsonValue();
for (const v of ["&variant=power", ""]) {
  await p.go(`/p/${code}?${p.query}${v}`);
  const text = await settled(p);
  const seated = await p.page.evaluate(() => {
    const k = window.__kubb?.pitch;
    return Object.values(k?.room?.doc?.teams ?? {}).some((t) =>
      t?.includes(k.you),
    );
  });
  say(
    !seated && !NAMES.test(text),
    `a friend's mode pitch${v} stays shut`,
    `"${text.slice(0, 140)}"`,
  );
}
say(
  !p.errors.length,
  "no page error",
  p.errors.map((e) => e.text.slice(0, 160)).join(" | "),
);
console.log(`${wrong} wrong`);
await Promise.race([world.close(), new Promise((r) => setTimeout(r, 5000))]);
process.exit(wrong ? 1 : 0);
