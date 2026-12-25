// Telling a pitch that a device is no longer the one in use (API.md "The device in use",
// PROTOCOL.md section 5 "release"): the pitch server's signed POST /release, from the
// same address as GET /live, signed with the card key the client function already holds.
// The pitch then sends that device's members there `elsewhere` and closes them, and
// refuses that device's cards from before the move. It never fails the call that took the account: a
// pitch that cannot be told is logged, and the device finds out at its next act.

import { createHmac } from "node:crypto";
import { LIVE_URL } from "./pitch-list.ts";

export const RELEASE_URL = LIVE_URL.replace(/\/live$/, "/release");
export const RELEASE_TIMEOUT_MS = 2_500;

// The text POST /release signs: "throwing-wood release <at ms> <pitch> <acct> <d> <u>".
export const releaseText = ({
  at,
  pitch,
  acct,
  d,
  u,
}: {
  at?: any;
  pitch?: any;
  acct?: any;
  d?: any;
  u?: any;
}) => `throwing-wood release ${at} ${pitch} ${acct} ${d} ${u}`;

export const releaseSignature = (key: string, fields: any) =>
  `sha256=${createHmac("sha256", key).update(releaseText(fields)).digest("hex")}`;

// async ({ pitch, acct, d, u }) -> void: `u` the account's move number now (API.md "The
// device in use"): that device's cards with a lower one are refused there.
export function pitchReleaser({
  key, // async () => the card key, or null
  fetch = globalThis.fetch,
  url = RELEASE_URL,
  now = Date.now,
  log = () => {},
  timeoutMs = RELEASE_TIMEOUT_MS,
}: {
  key: (...args: any[]) => any;
  fetch?: (...args: any[]) => any;
  url?: string;
  now?: (...args: any[]) => any;
  log?: (...args: any[]) => any;
  timeoutMs?: number;
}) {
  return async function release({
    pitch,
    acct,
    d,
    u,
  }: {
    pitch?: any;
    acct?: any;
    d?: any;
    u?: any;
  }) {
    let secret: any = null;
    try {
      secret = await key();
    } catch {}
    if (!secret) return;
    const sent = now();
    const fields = { at: sent, pitch, acct, d, u };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-release-at": String(sent),
          "x-release-signature": releaseSignature(secret, fields),
        },
        body: JSON.stringify({ pitch, acct, d, u }),
        signal: ctl.signal,
      });
      if (!res.ok) log({ event: "warn", warn: "release", status: res.status });
    } catch (error) {
      log({ event: "warn", warn: "release", name: error?.name });
    } finally {
      clearTimeout(timer);
    }
  };
}
