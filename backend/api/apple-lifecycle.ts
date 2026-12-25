// Apple event receipts, forwarding holds and the encrypted revocation token
// live outside the exported account partition.
import { ApiError } from "./checks.ts";
import { APPLE_ISSUER } from "./apple-provider.ts";
import { openGate } from "./social-writes.ts";
import type { AccountsStore } from "./types.ts";

export const isRelay = (email: string | null | undefined) =>
  email?.endsWith("@privaterelay.appleid.com");
const expired = () =>
  new ApiError("apple-proof", "Verify with Apple again.", 401);
const unavailable = () => new ApiError("unavailable", "Try again later.", 503);
const ownerKey = (identity: string) => "apple#" + identity;
const lifeKey = (identity: string) => "apple-life#" + identity;
const tokenKey = (id: string) => ({
  pk: "apple-credential#" + id,
  sk: "token",
});

export function appleLifecycle({
  store,
  service,
  seconds,
  hash,
  emailOf,
  newsletter,
  random,
}: {
  store: AccountsStore;
  service: {
    client: (...args: any[]) => any;
    exchange: (...args: any[]) => any;
    notification: (...args: any[]) => any;
    open: (...args: any[]) => any;
    revoke: (...args: any[]) => any;
    seal: (...args: any[]) => any;
  } | null;
  seconds: () => number;
  hash: (...args: any[]) => any;
  emailOf: (...args: any[]) => any;
  newsletter: {
    remove: (...args: any[]) => any;
    subscribe: (...args: any[]) => any;
    unsubscribe: (...args: any[]) => any;
  } | null;
  random: (size: number) => Buffer;
}) {
  const relayKey = (email: string) => ({
    pk: "email#" + hash("email", email),
    sk: "forwarding",
  });
  const digest = (subject: string) =>
    hash("apple", JSON.stringify([APPLE_ISSUER, subject]));
  // A hold is ours (`by: "disconnect"`: we revoked the consent the relay came with) or
  // Apple's (no `by`: the player turned forwarding off there). An Apple identity token
  // says whose the relay is, never whether it forwards, so a fresh authorization
  // undoes only ours. Apple's stays until its email-enabled notice.
  const OURS = "disconnect";
  async function hold(email: string | null | undefined) {
    if (!isRelay(email)) return null;
    const row = await store.get(relayKey(email!).pk, "forwarding");
    return row?.disabled === true ? row : null;
  }
  const held = async (email: string) => !!(await hold(email));
  // whether a new Apple authorization would leave this relay without mail
  async function heldByApple(email: string) {
    const row = await hold(email);
    return !!row && row.by !== OURS;
  }
  // Never takes over a hold already there: ours would let a later link lift Apple's.
  async function pause(email: string) {
    if (!isRelay(email)) return [];
    const row = await store.get(relayKey(email).pk, "forwarding");
    if (row?.disabled) return [];
    return [
      {
        put: { ...relayKey(email), disabled: true, by: OURS },
        ...(row ? { equals: { disabled: false } } : { absent: true }),
      },
    ];
  }
  async function resume(email: string | null | undefined) {
    if ((await hold(email))?.by !== OURS) return [];
    return [
      {
        ...relayKey(email!),
        equals: { disabled: true, by: OURS },
        remove: true,
      },
    ];
  }

  // The notification barrier also covers an authorization that was awaiting
  // the player's confirmation before a consent change or disconnect. The same
  // barrier keeps an authorization older than a disconnect from lifting its hold.
  async function grant(
    id: string,
    {
      identity,
      credential,
      issuedAt,
      email,
    }: {
      identity: string;
      credential?: string;
      issuedAt?: number;
      email?: string | null;
    },
  ) {
    if (!credential) return [];
    if (!Number.isSafeInteger(issuedAt)) throw expired();
    return [
      {
        pk: lifeKey(identity),
        sk: "state",
        below: { invalidated: issuedAt },
        missing: ["deleted"],
        set: { owner: id, authorized: issuedAt },
      },
      { put: { ...tokenKey(id), identity, credential } },
      ...(await resume(email)),
    ];
  }

  async function revoke(id: string, identity: string) {
    const key = tokenKey(id);
    const token = await store.get(key.pk, key.sk);
    if (!token) return;
    if (token.identity !== identity || !service) throw unavailable();
    await service.revoke(token.credential);
  }

  function retire(id: string, identity: string) {
    return [
      { ...tokenKey(id), remove: true },
      {
        pk: lifeKey(identity),
        sk: "state",
        set: { invalidated: seconds() },
        unset: ["owner", "authorized"],
      },
    ];
  }

  async function notify(payload: string) {
    if (!service) throw unavailable();
    const { subject, type, at, jti, email } =
      await service.notification(payload);
    const identity = digest(subject);
    const pk = lifeKey(identity);
    const receipt = {
      pk: "apple-event#" + hash("apple-event", jti),
      sk: "seen",
      exp: seconds() + 30 * 86400,
    };
    const forwarding = type === "email-disabled" || type === "email-enabled";
    const deleted = type === "account-deleted";
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await store.get(receipt.pk, receipt.sk)) return;
      const state = await store.get(pk, "state");
      const clock = forwarding ? "forwarded" : "invalidated";
      if (state?.deleted || (!deleted && state?.[clock] >= at)) return;
      // A delayed revoke for an older grant must not invalidate the
      // authorization the player has since renewed.
      if (type === "consent-revoked" && state?.authorized > at) return;
      const linked = await store.get(ownerKey(identity), "acct");
      const id = linked?.id;
      const account = "acct#" + id;
      const owner = state?.owner;
      const writes: any[] = [
        { put: receipt, absent: true },
        {
          pk,
          sk: "state",
          ...(owner
            ? {
                equals: {
                  owner,
                  ...(state.authorized ? { authorized: state.authorized } : {}),
                },
              }
            : {}),
          ...(deleted ? {} : { below: { [clock]: at } }),
          missing: owner ? ["deleted"] : ["deleted", "owner"],
          set: { [clock]: at, ...(deleted ? { deleted: true } : {}) },
          ...(deleted ? { unset: ["owner"] } : {}),
        },
      ];
      if (!id && forwarding && isRelay(emailOf(email))) {
        writes.push({
          put: {
            ...relayKey(emailOf(email)),
            disabled: type === "email-disabled",
          },
        });
      }
      if (id) {
        const binding = await store.get(account, "apple");
        if (binding?.identity !== identity) continue;
        writes.push(openGate(id));
        if (!forwarding) {
          writes.push({ ...tokenKey(id), remove: true });
          if (deleted) {
            writes.push(
              { pk: account, sk: "apple", equals: { identity }, remove: true },
              {
                pk: ownerKey(identity),
                sk: "acct",
                equals: { id },
                remove: true,
              },
            );
          } else {
            writes.push({
              pk: account,
              sk: "apple",
              equals: { identity },
              set: { epoch: random(16).toString("base64url"), inactive: true },
            });
          }
        }
        const mail = await store.get(account, "email");
        if (
          mail &&
          isRelay(mail.email) &&
          (deleted || (forwarding && emailOf(email) === mail.email))
        ) {
          const disabled = type !== "email-enabled";
          // Buttondown is independent of the login mail. Pause it before
          // acknowledging the event so a failed delivery can be retried.
          if (mail.newsletter) {
            if (!newsletter) throw unavailable();
            try {
              if (disabled) await newsletter.unsubscribe(mail.email);
              else await newsletter.subscribe(mail.email);
            } catch {
              throw unavailable();
            }
          }
          writes.push({ put: { ...relayKey(mail.email), disabled } });
        }
      }
      if (await store.atomic(writes)) return;
    }
    throw unavailable();
  }
  return { grant, revoke, retire, notify, held, heldByApple, pause };
}
