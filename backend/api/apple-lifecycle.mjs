// Apple event receipts, forwarding holds and the encrypted revocation token
// live outside the exported account partition.
import { ApiError } from "./checks.mjs";
import { APPLE_ISSUER } from "./apple-provider.mjs";
import { openGate } from "./social-writes.mjs";

export const isRelay = (email) => email?.endsWith("@privaterelay.appleid.com");
const expired = () =>
  new ApiError("apple-proof", "Verify with Apple again.", 401);
const unavailable = () => new ApiError("unavailable", "Try again later.", 503);
const ownerKey = (identity) => "apple#" + identity;
const lifeKey = (identity) => "apple-life#" + identity;
const tokenKey = (id) => ({ pk: "apple-credential#" + id, sk: "token" });

export function appleLifecycle({
  store,
  service,
  seconds,
  hash,
  emailOf,
  newsletter,
  random,
}) {
  const relayKey = (email) => ({
    pk: "email#" + hash("email", email),
    sk: "forwarding",
  });
  const digest = (subject) =>
    hash("apple", JSON.stringify([APPLE_ISSUER, subject]));
  async function held(email) {
    if (!isRelay(email)) return false;
    return (
      (await store.get(relayKey(email).pk, "forwarding"))?.disabled === true
    );
  }

  // The notification barrier also covers an authorization that was awaiting
  // the player's confirmation before a consent change or disconnect.
  function grant(id, { identity, credential, issuedAt }) {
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
    ];
  }

  async function revoke(id, identity) {
    const key = tokenKey(id);
    const token = await store.get(key.pk, key.sk);
    if (!token) return;
    if (token.identity !== identity || !service) throw unavailable();
    await service.revoke(token.credential);
  }

  function retire(id, identity) {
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

  async function notify(payload) {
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
      const writes = [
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
  return { grant, revoke, retire, notify, held };
}
