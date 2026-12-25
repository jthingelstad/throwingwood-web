// FCM HTTP v1. No Firebase dependency in the game API. Provider response bodies,
// device tokens, registration credentials and message text never enter logs.
import { sign } from "node:crypto";

const audience = "https://oauth2.googleapis.com/token";
const encoded = (value: {
  alg?: string;
  aud?: string;
  exp?: number;
  iat?: number;
  iss?: string;
  scope?: string;
  typ?: string;
}) => Buffer.from(JSON.stringify(value)).toString("base64url");
// The service account, an object or its JSON as a string: the console's key/value editor
// keeps every value a string.
export function serviceAccount(value: any) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return null;
  try {
    const v = JSON.parse(value);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export function fcmSender({
  keys,
  fetch = globalThis.fetch,
  now = Date.now,
}: {
  keys?: any;
  fetch?: (...args: any[]) => any;
  now?: (...args: any[]) => any;
}) {
  let bearer: any,
    expires = 0,
    project: any;
  async function authorize(service: {
    client_email: string;
    private_key: any;
    project_id: string;
  }) {
    const iat = Math.floor(now() / 1000);
    if (bearer && expires > iat + 60 && service.project_id === project) return;
    const data =
      encoded({ alg: "RS256", typ: "JWT" }) +
      "." +
      encoded({
        iss: service.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: audience,
        iat,
        exp: iat + 3600,
      });
    const assertion =
      data +
      "." +
      sign("sha256", Buffer.from(data), service.private_key).toString(
        "base64url",
      );
    const res = await fetch(audience, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!res.ok) throw new Error("authorization");
    const body = await res.json();
    if (!body.access_token) throw new Error("authorization");
    project = service.project_id;
    bearer = body.access_token;
    expires = iat + Math.min(3600, Number(body.expires_in) || 0);
  }
  return {
    async send({
      token,
      pitch,
      text,
    }: {
      token: string;
      pitch: string;
      text: string;
    }) {
      try {
        const service = serviceAccount((await keys())?.FCM_SERVICE_ACCOUNT);
        if (!service?.project_id)
          return { ok: false, status: 503, reason: "unconfigured" };
        await authorize(service);
        const res = await fetch(
          "https://fcm.googleapis.com/v1/projects/" +
            encodeURIComponent(service.project_id) +
            "/messages:send",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(4000),
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + bearer,
            },
            body: JSON.stringify({
              message: {
                token,
                data: { pitch, text },
                android: { priority: "high", ttl: "600s", collapse_key: pitch },
              },
            }),
          },
        );
        if (res.ok) return { ok: true };
        if (res.status === 401) expires = 0;
        const gone =
          res.status === 404 &&
          (await res.json())?.error?.details?.some(
            (d: { errorCode: string }) => d.errorCode === "UNREGISTERED",
          );
        return {
          ok: false,
          status: res.status,
          gone: !!gone,
          reason: gone ? "unregistered" : "refused",
        };
      } catch {
        return { ok: false, status: 503, reason: "unavailable" };
      }
    },
  };
}
