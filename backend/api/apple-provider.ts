// The only Apple network boundary. The caller supplies the platform inferred
// from the request, never a client ID, key URL, redirect or verification key.
import {
  CompactEncrypt,
  compactDecrypt,
  createRemoteJWKSet,
  customFetch,
  importPKCS8,
  jwtVerify,
  SignJWT,
} from "jose";
import { ApiError } from "./checks.ts";

export const APPLE_ISSUER = "https://appleid.apple.com";
const unavailable = () =>
  new ApiError("unavailable", "Apple sign-in is unavailable.", 503);
const invalid = () =>
  new ApiError("apple-proof", "Verify with Apple again.", 401);
const text = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim();
const truth = (value: unknown) => value === true || value === "true";
const events = new Set([
  "consent-revoked",
  "account-deleted",
  "email-disabled",
  "email-enabled",
]);

// Keep upstream errors and credentials out of request logs, including failures
// to read a key or decrypt a stored token.
export function appleProvider({
  keys,
  fetch = globalThis.fetch,
  now = Date.now,
}: {
  keys?: any;
  fetch?: (...args: any[]) => any;
  now?: (...args: any[]) => any;
}) {
  const seconds = () => Math.floor(now() / 1000);
  const jwks = createRemoteJWKSet(new URL("/auth/keys", APPLE_ISSUER), {
    [customFetch]: (url, options) =>
      fetch(url, { ...options, redirect: "error" }),
    timeoutDuration: 5000,
  });

  async function config() {
    const c = await keys().catch(() => null);
    if (!c) throw unavailable();
    return c;
  }

  async function client(platform: string) {
    const c = await config();
    const web = platform === "web";
    const audience = web ? c.APPLE_WEB_ID : c.APPLE_APP_ID;
    if (
      !text(audience) ||
      (web &&
        !/^https:\/\/play\.throwingwood\.com\/[^?#]*$/.test(
          c.APPLE_REDIRECT_URI,
        ))
    )
      throw unavailable();
    return { audience, ...(web ? { redirectUri: c.APPLE_REDIRECT_URI } : {}) };
  }

  async function post(
    path: string,
    audience: string,
    fields: {
      code?: string;
      grant_type?: string;
      redirect_uri?: string;
      token?: string;
      token_type_hint?: string;
    },
  ) {
    const c = await config();
    try {
      if (![c.APPLE_TEAM_ID, c.APPLE_KEY_ID, c.APPLE_PRIVATE_KEY].every(text))
        throw unavailable();
      const key = await importPKCS8(c.APPLE_PRIVATE_KEY, "ES256");
      const secret = await new SignJWT({})
        .setProtectedHeader({ alg: "ES256", kid: c.APPLE_KEY_ID })
        .setSubject(audience)
        .setAudience(APPLE_ISSUER)
        .setIssuer(c.APPLE_TEAM_ID)
        .setIssuedAt(seconds())
        .setExpirationTime(seconds() + 300)
        .sign(key);
      const response = await fetch(APPLE_ISSUER + path, {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: audience,
          client_secret: secret,
          ...fields,
        }),
      });
      if (path === "/auth/token" && response.status === 400) throw invalid();
      if (!response.ok) throw unavailable();
      return path === "/auth/token" ? await response.json() : null;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw unavailable();
    }
  }

  async function verify(token: string, audience: string, nonce?: string) {
    try {
      const { payload: p, protectedHeader } = await jwtVerify(token, jwks, {
        algorithms: ["RS256"],
        issuer: APPLE_ISSUER,
        audience,
        currentDate: new Date(now()),
        requiredClaims: nonce
          ? ["sub", "iat", "exp", "nonce"]
          : ["iat", "jti", "events"],
      });
      if (
        !text(protectedHeader.kid) ||
        !Number.isSafeInteger(p.iat) ||
        p.iat! > seconds() + 30 ||
        typeof p.aud !== "string" ||
        (nonce &&
          (p.nonce !== nonce || !text(p.sub) || seconds() - p.iat! > 300))
      )
        throw invalid();
      return p;
    } catch (error) {
      if (error?.code === "ERR_JWKS_TIMEOUT" || error instanceof TypeError)
        throw unavailable();
      throw invalid();
    }
  }

  async function wrappingKey() {
    const c = await config();
    if (!text(c.APPLE_TOKEN_KEY)) throw unavailable();
    const key = Buffer.from(c.APPLE_TOKEN_KEY, "base64url");
    if (key.length !== 32 || key.toString("base64url") !== c.APPLE_TOKEN_KEY)
      throw unavailable();
    return key;
  }
  async function seal(
    value: {
      audience?: string;
      credential?: string;
      issuedAt?: number;
      issuer?: string;
      subject?: string;
      token?: string;
      verifiedAt?: number;
      verifiedEmail?: string | null;
    },
    purpose: string,
  ) {
    return new CompactEncrypt(Buffer.from(JSON.stringify(value)))
      .setProtectedHeader({
        alg: "dir",
        enc: "A256GCM",
        typ: purpose,
      })
      .encrypt(await wrappingKey());
  }
  async function open(value: string, purpose: string) {
    try {
      const { plaintext, protectedHeader } = await compactDecrypt(
        value,
        await wrappingKey(),
        {
          keyManagementAlgorithms: ["dir"],
          contentEncryptionAlgorithms: ["A256GCM"],
        },
      );
      if (protectedHeader.typ !== purpose) throw unavailable();
      return JSON.parse(Buffer.from(plaintext).toString());
    } catch {
      throw unavailable();
    }
  }

  return {
    client,
    seal,
    open,
    async exchange(
      {
        platform,
        audience,
        nonce,
      }: { platform: string; audience: string; nonce: string },
      { identityToken, code }: { identityToken: string; code: string },
    ) {
      const current = await client(platform);
      if (current.audience !== audience || !text(code) || !text(identityToken))
        throw invalid();
      const front = await verify(identityToken, audience, nonce);
      const reply = await post("/auth/token", audience, {
        code,
        grant_type: "authorization_code",
        ...(current.redirectUri ? { redirect_uri: current.redirectUri } : {}),
      });
      if (!text(reply?.id_token) || !text(reply.refresh_token)) throw invalid();
      const back = await verify(reply.id_token, audience, nonce);
      if (back.sub !== front.sub) throw invalid();
      const email =
        truth(back.email_verified) && text(back.email) ? back.email : null;
      return {
        issuer: APPLE_ISSUER,
        subject: back.sub,
        verifiedAt: seconds(),
        issuedAt: Math.min(front.iat!, back.iat!),
        verifiedEmail: email,
        credential: await seal(
          { audience, token: reply.refresh_token },
          "apple-refresh",
        ),
      };
    },
    async revoke(credential: string) {
      const { audience, token } = await open(credential, "apple-refresh");
      await post("/auth/revoke", audience, {
        token,
        token_type_hint: "refresh_token",
      });
    },
    async notification(token: string) {
      const c = await config();
      if (!text(c.APPLE_APP_ID)) throw unavailable();
      const p = await verify(token, c.APPLE_APP_ID);
      let event: any = p.events;
      if (typeof event === "string") {
        try {
          event = JSON.parse(event);
        } catch {
          throw invalid();
        }
      }
      const time = event?.event_time;
      // Apple has sent event times in both seconds and milliseconds.
      const at = time > 1e12 ? Math.floor(time / 1000) : time;
      if (
        !text(p.jti) ||
        !events.has(event?.type) ||
        !text(event.sub) ||
        !Number.isSafeInteger(time) ||
        time <= 0 ||
        at > seconds() + 30
      )
        throw invalid();
      return {
        type: event.type,
        subject: event.sub,
        at,
        jti: p.jti,
        email: event.email,
      };
    },
  };
}
