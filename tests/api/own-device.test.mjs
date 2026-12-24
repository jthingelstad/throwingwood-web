// What stays with the player's own phone or browser, and what signing out everywhere ends
// (API.md "Signing in a TV", "The session"): over the memory table and over DynamoDB's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./pitch-setup.mjs";

const PHONE = {
  platform: "android",
  token: "a-device-token-of-the-test-0123456789-0123456789",
};

for (const kind of ["memory", "dynamo"]) {
  const begin = async () => {
    const s = setup({ kind });
    const a = await s.signIn("a@example.com");
    const everywhere = (cookie) =>
      s.call("POST", "/account/signout", {
        cookie,
        body: { everywhere: true },
      });
    const confirmed = async (cookie) => {
      const { code, poll } = (await s.call("POST", "/account/tv")).json;
      const yes = await s.call("POST", "/account/tv/confirm", {
        cookie,
        body: { code },
      });
      assert.equal(yes.status, 200);
      return () => s.call("POST", "/account/tv/poll", { body: { code, poll } });
    };
    const devices = async (id) =>
      (await s.store.query(`acct#${id}`, "device#")).length;
    return { s, a, everywhere, confirmed, devices };
  };

  test(`${kind}: a TV neither exports nor deletes the player, and stays signed in`, async () => {
    const { s, a, confirmed } = await begin();
    const got = await (await confirmed(a.cookie))();
    assert.equal(got.status, 200);
    const tv = got.headers["set-cookie"].split(";")[0];
    for (const [method, path] of [
      ["GET", "/account/export"],
      ["DELETE", "/account"],
    ]) {
      const no = await s.call(method, path, { cookie: tv });
      assert.deepEqual([no.status, no.json.error], [403, "other-device"]);
      assert.equal(
        (await s.call("GET", "/account", { cookie: tv })).status,
        200,
      );
    }
    const mine = await s.call("GET", "/account/export", { cookie: a.cookie });
    assert.equal(mine.status, 200);
    const gone = await s.call("DELETE", "/account", { cookie: a.cookie });
    assert.equal(gone.status, 204);
  });

  test(`${kind}: signing out everywhere ends a TV code already confirmed`, async () => {
    const { s, a, everywhere, confirmed } = await begin();
    const poll = await confirmed(a.cookie);
    await everywhere(a.cookie);
    const no = await poll();
    assert.deepEqual([no.status, no.json.error], [404, "expired"]);
    // signed in again, a new code works, in the account's new generation too
    const again = await s.signIn("a@example.com");
    assert.equal((await (await confirmed(again.cookie))()).status, 200);
    // and one phone's own sign-out leaves the code be
    const kept = await confirmed(again.cookie);
    await s.call("POST", "/account/signout", { cookie: again.cookie });
    assert.equal((await kept()).status, 200);
  });

  test(`${kind}: signing out everywhere ends every device's notifications, this account's alone`, async () => {
    const { s, a, everywhere, devices } = await begin();
    const b = await s.signIn("b@example.com");
    const put = (cookie, token) =>
      s.call("PUT", "/account/device", { cookie, body: { ...PHONE, token } });
    for (const [who, token] of [
      [a, `${PHONE.token}-1`],
      [a, `${PHONE.token}-2`],
      [b, `${PHONE.token}-3`],
    ])
      assert.equal((await put(who.cookie, token)).status, 204);
    // an ordinary sign-out is this session's alone
    const other = await s.signIn("a@example.com");
    await s.call("POST", "/account/signout", { cookie: other.cookie });
    assert.equal(await devices(a.id), 2);
    await everywhere(a.cookie);
    assert.deepEqual([await devices(a.id), await devices(b.id)], [0, 1]);
    // the phone registers again at its next sign-in, whoever signs in there
    assert.equal((await put(b.cookie, `${PHONE.token}-1`)).status, 204);
    const back = await s.signIn("a@example.com");
    assert.equal((await put(back.cookie, `${PHONE.token}-2`)).status, 204);
    assert.equal(await devices(a.id), 1);
  });
}
