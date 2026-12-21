// A mode's "your turn" notices, as its Games turn them on and off
// (src/modes/turn-notices.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { noticesNow, setNotices } from "../../src/modes/turn-notices.js";

const browser = (state, enable = "on") => ({
  state: () => state,
  enable: async function () {
    this.asked = true;
    if (enable === "on") this.state = () => "on";
    return enable;
  },
});
const on = { turnNotices: true };
const off = { turnNotices: false };

test("on needs both the account's switch and this browser's leave", () => {
  assert.equal(noticesNow(on, browser("on")), "on");
  assert.equal(noticesNow(on, browser("ask")), "off");
  assert.equal(noticesNow(off, browser("on")), "off");
  assert.equal(noticesNow(on, browser("denied")), "denied");
  assert.equal(noticesNow(on, browser("unsupported")), null);
  assert.equal(noticesNow({}, browser("on")), null);
  assert.equal(noticesNow(null, browser("on")), null);
});

test("turning on asks the browser first, and the api only when it must change", async () => {
  const said = [];
  const api = {
    setTurnNotices: async (v) => {
      said.push(v);
      return { turnNotices: v };
    },
  };
  let push = browser("ask");
  let r = await setNotices(true, { push, api, account: on });
  assert.deepEqual([r.state, said], ["on", []]);
  r = await setNotices(true, { push, api, account: off });
  assert.deepEqual([r.state, r.account, said], ["on", on, [true]]);
  push = browser("on");
  r = await setNotices(false, { push, api, account: on });
  assert.deepEqual(
    [r.state, push.asked, said],
    ["off", undefined, [true, false]],
  );
  r = await setNotices(true, {
    push: browser("ask", "denied"),
    api,
    account: off,
  });
  assert.equal(r.state, "denied");
  await assert.rejects(
    setNotices(true, { push: browser("ask", "failed"), api, account: off }),
  );
});
