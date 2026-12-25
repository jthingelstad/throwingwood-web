import { sameKey } from "./http.ts";
import { sign } from "./push.ts";
import type { Fields } from "../types.ts";

const RELEASE_SKEW_MS = 5 * 60 * 1000; // as /live's

// POST /release (server 42; PROTOCOL.md section 5 "release"): the api says a device is
// no longer the one in use. Signed like /live with CARD_KEY: `x-release-at` (ms) and
// `x-release-signature: sha256=<hex HMAC-SHA256 of "throwing-wood release <at> <pitch>
// <acct> <d> <u>">`, over the body's fields. Anything else answers 404.
export const RELEASE_ACCT = /^[A-Za-z0-9_-]{16}$/;
export const RELEASE_DEVICE = /^[0-9a-f]{16}$/;

export async function releaseOk(
  request: Request,
  secret: string | undefined,
  body: Fields,
  now = Date.now(),
) {
  if (!secret) return false;
  const at = request.headers.get("x-release-at") ?? "";
  if (!/^\d{1,15}$/.test(at) || Math.abs(now - Number(at)) > RELEASE_SKEW_MS)
    return false;
  const want = `sha256=${await sign(
    secret,
    `throwing-wood release ${at} ${body.pitch} ${body.acct} ${body.d} ${body.u}`,
  )}`;
  return sameKey(request.headers.get("x-release-signature") ?? "", want);
}
