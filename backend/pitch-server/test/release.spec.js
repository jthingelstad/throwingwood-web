// POST /release (server 42; PROTOCOL.md section 5 "release", backend/api/API.md "The device
// in use"): the api tells a pitch that a device is no longer the one in use. Signed with
// the card key; that device's player is told `elsewhere` and closed (4003).
import { describe, expect, it } from "vitest";
import { join, newCode, raw, waitUntil } from "./helpers.js";
import { CARD_TEST_KEY } from "./receiver.mjs";
import { CARD, signCard } from "../card.mjs";

const ACCT = "AbCdEfGhIjKlMnOp";
const D = "0123456789abcdef";
const now = () => Math.floor(Date.now() / 1000);
const card = (u) =>
  signCard(
    {
      acct: ACCT,
      name: "Brave Birch",
      king: "mars",
      d: D,
      u,
      iat: now(),
      exp: now() + CARD.ttl,
    },
    CARD_TEST_KEY,
  );

async function signed(body, at = Date.now(), secret = CARD_TEST_KEY) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const text = `throwing-wood release ${at} ${body.pitch} ${body.acct} ${body.d} ${body.u}`;
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(text),
  );
  const hex = [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return {
    method: "POST",
    headers: {
      "x-release-at": String(at),
      "x-release-signature": `sha256=${hex}`,
    },
    body: JSON.stringify(body),
  };
}

describe("POST /release (server 42)", () => {
  it("tells the device's player and closes it; its old card is refused after", async () => {
    const code = newCode();
    const web = await join(code, "web", { rev: 3, card: card(1) });
    expect(web.joined.card).toEqual({ taken: true });
    const body = { pitch: code, acct: ACCT, d: D, u: 2 };
    const res = await raw("/release", await signed(body));
    expect(res.status).toBe(204);
    const told = await web.next((f) => f.t === "error");
    expect(told.code).toBe("elsewhere");
    await waitUntil(() => web.closed);
    expect(web.closed.code).toBe(4003);
    const again = await join(code, "web2", { rev: 3, card: card(1) });
    expect(again.joined).toMatchObject({ t: "error", code: "elsewhere" });
    const back = await join(code, "web3", { rev: 3, card: card(2) });
    expect(back.joined.t).toBe("joined");
    back.close();
  });

  it("is not found without a good, fresh signature over its fields", async () => {
    const body = { pitch: newCode(), acct: ACCT, d: D, u: 2 };
    expect((await raw("/release", { method: "POST" })).status).toBe(404);
    const wrong = await signed(body, Date.now(), "not-the-key");
    expect((await raw("/release", wrong)).status).toBe(404);
    const old = await signed(body, Date.now() - 10 * 60 * 1000);
    expect((await raw("/release", old)).status).toBe(404);
    const other = await signed({ ...body, d: "fedcba9876543210" });
    other.body = JSON.stringify(body);
    expect((await raw("/release", other)).status).toBe(404);
    const get = await signed(body);
    expect(
      (await raw("/release", { ...get, method: "GET", body: undefined }))
        .status,
    ).toBe(404);
    // a pitch nobody has used: nothing to tell, still 204
    expect((await raw("/release", await signed(body))).status).toBe(204);
  });
});
