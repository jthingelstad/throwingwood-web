// Web Push for Follow a pitch (API.md "Watch a pitch"): one notification to one browser
// subscription, with no dependency. The message is encrypted for the browser (RFC 8291,
// aes128gcm) and the request carries a VAPID JWT (RFC 8292) signed ES256 with the
// server's key. The key pair is VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in
// throwing-wood/api-runtime, made by Jamie (`npx web-push generate-vapid-keys`: both
// base64url, the public key the 65-byte uncompressed point, the private key its 32-byte
// scalar) and never read by a session. Without them nothing is sent: `send` answers
// `unconfigured` and `publicKey()` null, so the web offers no notifications.
//
//   send({ token, keys: { p256dh, auth }, text, title, pitch }) -> { ok, gone, status, reason }
//
// `token` is the subscription's endpoint, checked against PUSH_HOSTS when it was
// registered (social.ts putDevice) and again here, so the function only ever calls a
// browser vendor's push service. `gone`: the service says the subscription is no more
// (404 or 410): the caller drops it. Provider bodies, endpoints and text are never logged.
import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign,
} from "node:crypto";

// The push services of the browsers that play the game: Chrome and Edge (FCM),
// Firefox (Mozilla autopush), Safari (Apple), and Windows' own (WNS).
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];
const B64URL = /^[A-Za-z0-9_-]+$/;
const TTL_S = 600; // ten minutes, as the Apple push: a join an hour late is no news
const JWT_LIFE_S = 12 * 3600;
const RECORD = 4096;
// The VAPID subject: how a push service reaches the sender. A page, not an address
// (this repository is public; the support page carries the address).
export const VAPID_SUBJECT = "https://throwingwood.com/support/";

const b64 = (x: Buffer | string) => Buffer.from(x).toString("base64url");
const unb64 = (s: string) => Buffer.from(String(s), "base64url");
const hmac = (key: Buffer, data: Buffer) =>
  createHmac("sha256", key).update(data).digest();

// A subscription endpoint the api will call: https, a known push service, no
// credentials or port, at most 1024 characters. Answers the URL or null.
export function pushEndpoint(text: string | null) {
  if (typeof text !== "string" || text.length > 1024) return null;
  let u;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    return null;
  if (!PUSH_HOSTS.some((h) => h.test(u.hostname))) return null;
  return u;
}

// A subscription's keys: p256dh the browser's P-256 point (65 bytes), auth 16 bytes.
export function subscriptionKeys(
  keys: { auth: string; p256dh: string } | null | undefined,
) {
  if (!keys || typeof keys !== "object") return null;
  const { p256dh, auth } = keys;
  if (typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (
    !B64URL.test(p256dh.replace(/=+$/, "")) ||
    !B64URL.test(auth.replace(/=+$/, ""))
  )
    return null;
  const p = unb64(p256dh);
  const a = unb64(auth);
  if (p.length !== 65 || p[0] !== 4 || a.length !== 16) return null;
  return { p256dh: b64(p), auth: b64(a) };
}

// RFC 8291: the payload encrypted for one subscription, as one aes128gcm record.
// `salt` and `local` (an ECDH) are made fresh unless a test passes them.
export function encryptPayload(
  plaintext: string,
  { p256dh, auth }: { p256dh: string; auth: string },
  { salt = randomBytes(16), local = null }: { salt?: Buffer; local?: any } = {},
) {
  const ua = unb64(p256dh);
  const ecdh = local ?? createECDH("prime256v1");
  if (!local) ecdh.generateKeys();
  const as = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(ua);
  const prkKey = hmac(unb64(auth), shared);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    ua,
    as,
    Buffer.from([1]),
  ]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(
    prk,
    Buffer.from("Content-Encoding: aes128gcm\0\x01", "latin1"),
  ).subarray(0, 16);
  const nonce = hmac(
    prk,
    Buffer.from("Content-Encoding: nonce\0\x01", "latin1"),
  ).subarray(0, 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // the last (only) record: the text, then the delimiter 2
  const body = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(RECORD);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, body]);
}

// RFC 8292: `vapid t=<jwt>, k=<public key>` for the endpoint's origin.
export function vapidHeader({
  endpoint,
  publicKey,
  privateKey,
  now = Date.now,
}: {
  endpoint: string;
  publicKey: string;
  privateKey: string;
  now?: (...args: any[]) => any;
}) {
  const pub = unb64(publicKey);
  // the scalar as 32 bytes: a key written from a bare ECDH getPrivateKey() loses its
  // leading zero bytes (about one key in 256 is 31 bytes long), so it is padded back
  const raw = unb64(privateKey);
  if (pub.length !== 65 || pub[0] !== 4 || raw.length < 1 || raw.length > 32)
    throw new Error("vapid key");
  const d = Buffer.concat([Buffer.alloc(32 - raw.length), raw]);
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: b64(d),
      x: b64(pub.subarray(1, 33)),
      y: b64(pub.subarray(33, 65)),
    },
    format: "jwk",
  });
  const head = b64(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64(
    JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now() / 1000) + JWT_LIFE_S,
      sub: VAPID_SUBJECT,
    }),
  );
  const data = `${head}.${claims}`;
  const sig = sign("sha256", Buffer.from(data), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${data}.${b64(sig)}, k=${b64(pub)}`;
}

// What the service worker shows (src/sw/service-worker.js "push"): small JSON.
export function webPayload({
  title,
  text,
  pitch,
}: {
  title: string;
  text: string;
  pitch: string;
}) {
  return JSON.stringify({ title, body: text, pitch });
}

export function webPushSender({
  keys, // () -> { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } | null (handler.ts runtimeSecrets)
  fetch = globalThis.fetch,
  now = Date.now,
}: {
  keys?: any;
  fetch?: (...args: any[]) => any;
  now?: (...args: any[]) => any;
}) {
  async function pair() {
    const k = await keys();
    const pub = k?.VAPID_PUBLIC_KEY;
    const priv = k?.VAPID_PRIVATE_KEY;
    return typeof pub === "string" && pub && typeof priv === "string" && priv
      ? { publicKey: pub.trim(), privateKey: priv.trim() }
      : null;
  }
  return {
    // the key a browser subscribes with, or null: notifications are off
    async publicKey() {
      return (await pair())?.publicKey ?? null;
    },
    // `ttl`: how many seconds the push service keeps it for a device that is off
    async send({
      token,
      keys: sub,
      text,
      title,
      pitch,
      ttl = TTL_S,
    }: {
      token: string;
      keys?: any;
      text: string;
      title: string;
      pitch: string;
      ttl?: number;
    }) {
      const vapid = await pair();
      if (!vapid) return { ok: false, status: 503, reason: "unconfigured" };
      const url = pushEndpoint(token);
      const ua = subscriptionKeys(sub);
      if (!url || !ua)
        return {
          ok: false,
          gone: true,
          status: 400,
          reason: "bad-subscription",
        };
      let res;
      try {
        res = await fetch(url.href, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(4000),
          headers: {
            authorization: vapidHeader({ endpoint: url.href, ...vapid, now }),
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: String(ttl),
            urgency: "high",
            // one waiting notification a pitch: a newer one replaces it
            topic: pitch,
          },
          body: encryptPayload(webPayload({ title, text, pitch }), ua),
        });
        await res.body?.cancel?.();
      } catch {
        return { ok: false, status: 503, reason: "unavailable" };
      }
      if (res.status >= 200 && res.status < 300) return { ok: true };
      return {
        ok: false,
        gone: res.status === 404 || res.status === 410,
        status: res.status,
        reason: res.status === 404 || res.status === 410 ? "gone" : "refused",
      };
    },
  };
}
