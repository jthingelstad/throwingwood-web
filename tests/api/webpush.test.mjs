// Web Push (backend/api/webpush.mjs, API.md "Watch a pitch"): the payload decrypts as a
// browser decrypts it (RFC 8291, written out again here from the RFC, not from the
// sender), the VAPID header verifies with the public key (RFC 8292), only the browser
// vendors' push services are ever called, and the sender's answers. Nothing here calls
// out: the sender's fetch is a fake. Also the Apple key read however it was pasted.
import assert from "node:assert/strict";
import {
  createDecipheriv,
  createECDH,
  createHmac,
  createPublicKey,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  verify,
} from "node:crypto";
import { test } from "node:test";
import {
  VAPID_SUBJECT,
  encryptPayload,
  pushEndpoint,
  subscriptionKeys,
  vapidHeader,
  webPushSender,
} from "../../backend/api/webpush.mjs";
import { apnsJwt, apnsKey } from "../../backend/api/accounts-services.mjs";

const b64 = (x) => Buffer.from(x).toString("base64url");
const unb64 = (s) => Buffer.from(s, "base64url");
const hmac = (k, d) => createHmac("sha256", k).update(d).digest();

// a browser: its P-256 pair and auth secret, and how it opens a message
export function browser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    keys: { p256dh: b64(ecdh.getPublicKey()), auth: b64(auth) },
    open(body) {
      const salt = body.subarray(0, 16);
      const rs = body.readUInt32BE(16);
      const idlen = body[20];
      const as = body.subarray(21, 21 + idlen);
      const data = body.subarray(21 + idlen);
      assert.equal(rs, 4096);
      const shared = ecdh.computeSecret(as);
      const ikm = hmac(
        hmac(auth, shared),
        Buffer.concat([
          Buffer.from("WebPush: info\0"),
          ecdh.getPublicKey(),
          as,
          Buffer.from([1]),
        ]),
      );
      const prk = hmac(salt, ikm);
      const cek = hmac(
        prk,
        Buffer.from("Content-Encoding: aes128gcm\0\x01", "latin1"),
      ).subarray(0, 16);
      const nonce = hmac(
        prk,
        Buffer.from("Content-Encoding: nonce\0\x01", "latin1"),
      ).subarray(0, 12);
      const d = createDecipheriv("aes-128-gcm", cek, nonce);
      d.setAuthTag(data.subarray(data.length - 16));
      const plain = Buffer.concat([
        d.update(data.subarray(0, data.length - 16)),
        d.final(),
      ]);
      // the last record ends with its delimiter, 2, then any padding of zeros
      const end = plain.lastIndexOf(2);
      assert.ok(end >= 0 && plain.subarray(end + 1).every((b) => b === 0));
      return plain.subarray(0, end).toString("utf8");
    },
  };
}

// a VAPID pair as `web-push generate-vapid-keys` writes it
export function vapidPair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    VAPID_PUBLIC_KEY: b64(ecdh.getPublicKey()),
    VAPID_PRIVATE_KEY: b64(ecdh.getPrivateKey()),
  };
}

test("the payload opens in the browser, and only there", () => {
  const b = browser();
  const text = JSON.stringify({
    title: "T",
    body: "Épic Hickory is on",
    pitch: "k7mpq2rstw",
  });
  const body = encryptPayload(text, b.keys);
  assert.equal(b.open(body), text);
  // a fresh key and salt each time
  assert.notDeepEqual(
    body.subarray(0, 16),
    encryptPayload(text, b.keys).subarray(0, 16),
  );
  assert.throws(() => browser().open(body));
});

test("the VAPID header verifies with the public key, for the endpoint's origin", () => {
  const pair = vapidPair();
  const now = () => Date.UTC(2026, 11, 19, 12);
  const h = vapidHeader({
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    publicKey: pair.VAPID_PUBLIC_KEY,
    privateKey: pair.VAPID_PRIVATE_KEY,
    now,
  });
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h);
  assert.ok(m, h);
  assert.equal(m[4], pair.VAPID_PUBLIC_KEY);
  assert.deepEqual(JSON.parse(unb64(m[1])), { typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(unb64(m[2]));
  assert.deepEqual(claims, {
    aud: "https://fcm.googleapis.com",
    exp: now() / 1000 + 12 * 3600,
    sub: VAPID_SUBJECT,
  });
  const pub = unb64(pair.VAPID_PUBLIC_KEY);
  const key = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: b64(pub.subarray(1, 33)),
      y: b64(pub.subarray(33)),
    },
    format: "jwk",
  });
  assert.ok(
    verify(
      "sha256",
      Buffer.from(`${m[1]}.${m[2]}`),
      { key, dsaEncoding: "ieee-p1363" },
      unb64(m[3]),
    ),
  );
});

test("a private key that lost its leading zero bytes still signs", () => {
  // getPrivateKey() drops leading zeros: about one key in 256 is 31 bytes (a flaky run
  // of the test above found it, 2026-12-19)
  let ecdh;
  do {
    ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
  } while (ecdh.getPrivateKey().length === 32);
  const pub = ecdh.getPublicKey();
  const short = ecdh.getPrivateKey();
  assert.ok(short.length < 32);
  const h = vapidHeader({
    endpoint: "https://web.push.apple.com/x",
    publicKey: b64(pub),
    privateKey: b64(short),
  });
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=/.exec(h);
  const key = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: b64(pub.subarray(1, 33)),
      y: b64(pub.subarray(33)),
    },
    format: "jwk",
  });
  assert.ok(
    verify(
      "sha256",
      Buffer.from(`${m[1]}.${m[2]}`),
      { key, dsaEncoding: "ieee-p1363" },
      unb64(m[3]),
    ),
  );
  // nothing, or more than 32 bytes, is no key
  for (const bad of ["", b64(Buffer.alloc(33, 1))])
    assert.throws(
      () =>
        vapidHeader({
          endpoint: "https://web.push.apple.com/x",
          publicKey: b64(pub),
          privateKey: bad,
        }),
      /vapid key/,
    );
});

test("only the browsers' push services, over https, are endpoints", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://web.push.apple.com/QK8x",
    "https://wns2-by3p.notify.windows.com/w/?token=x",
  ])
    assert.ok(pushEndpoint(ok), ok);
  for (const no of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pw@fcm.googleapis.com/x",
    "https://evil.example/fcm.googleapis.com",
    "https://fcm.googleapis.com.evil.example/x",
    "https://169.254.169.254/latest",
    "not a url",
    null,
    "https://fcm.googleapis.com/" + "a".repeat(1100),
  ])
    assert.equal(pushEndpoint(no), null, String(no));
  const b = browser();
  assert.deepEqual(subscriptionKeys(b.keys), b.keys);
  assert.equal(subscriptionKeys({ p256dh: b.keys.p256dh, auth: "abc" }), null);
  assert.equal(subscriptionKeys({ p256dh: "x", auth: b.keys.auth }), null);
  assert.equal(subscriptionKeys(null), null);
});

test("the sender: off without the key pair; sent, gone and refused", async () => {
  const b = browser();
  const calls = [];
  let answer = 201;
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: answer });
  };
  const endpoint = "https://updates.push.services.mozilla.com/wpush/v2/x";
  const off = webPushSender({ keys: async () => ({}), fetch });
  assert.equal(await off.publicKey(), null);
  assert.deepEqual(
    await off.send({
      token: endpoint,
      keys: b.keys,
      text: "x",
      title: "t",
      pitch: "k7mpq2rstw",
    }),
    { ok: false, status: 503, reason: "unconfigured" },
  );
  assert.equal(calls.length, 0);

  const pair = vapidPair();
  const on = webPushSender({ keys: async () => pair, fetch });
  assert.equal(await on.publicKey(), pair.VAPID_PUBLIC_KEY);
  const msg = {
    token: endpoint,
    keys: b.keys,
    text: "Epic Hickory is on X. Tap to join.",
    title: "Kubb: Throwing Wood",
    pitch: "k7mpq2rstw",
  };
  assert.deepEqual(await on.send(msg), { ok: true });
  const [{ url, init }] = calls;
  assert.equal(url, endpoint);
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers["content-encoding"], "aes128gcm");
  assert.equal(init.headers.ttl, "600");
  assert.equal(init.headers.topic, "k7mpq2rstw");
  assert.match(init.headers.authorization, /^vapid t=/);
  assert.deepEqual(JSON.parse(b.open(init.body)), {
    title: "Kubb: Throwing Wood",
    body: "Epic Hickory is on X. Tap to join.",
    pitch: "k7mpq2rstw",
  });
  answer = 410;
  assert.deepEqual(await on.send(msg), {
    ok: false,
    gone: true,
    status: 410,
    reason: "gone",
  });
  answer = 429;
  assert.equal((await on.send(msg)).gone, false);
  // an endpoint that is not a push service is never called
  const before = calls.length;
  assert.equal(
    (await on.send({ ...msg, token: "https://evil.example/x" })).gone,
    true,
  );
  assert.equal(calls.length, before);
  // a fetch that throws is unavailable, not a crash
  const down = webPushSender({
    keys: async () => pair,
    fetch: async () => {
      throw new Error("down");
    },
  });
  assert.deepEqual(await down.send(msg), {
    ok: false,
    status: 503,
    reason: "unavailable",
  });
});

test("the Apple key, however it was pasted into the secret", async () => {
  const { privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
  for (const pasted of [
    pem,
    pem.replace(/\n/g, "\\n"), // a JSON string's escaped line breaks, kept as text
    pem.replace(/\n/g, " "), // the console's one-line field
    body, // the base64 alone
    `\n  ${pem}  \n`,
  ]) {
    const k = apnsKey(pasted, createPrivateKey);
    assert.equal(k.asymmetricKeyType, "ec");
    const jwt = await apnsJwt({ p8: pasted, keyId: "K", teamId: "T" });
    assert.match(jwt, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  }
});

test("the FCM service account, as an object or as its JSON in a string", async () => {
  const { serviceAccount } = await import("../../backend/api/fcm.mjs");
  const sa = { project_id: "p", client_email: "e", private_key: "k" };
  assert.deepEqual(serviceAccount(sa), sa);
  assert.deepEqual(serviceAccount(JSON.stringify(sa)), sa);
  assert.equal(serviceAccount("not json"), null);
  assert.equal(serviceAccount(undefined), null);
});
