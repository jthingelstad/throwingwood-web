// The code travels to the phone. Only the initiating desktop has the poll
// secret. Neither gives the holder a session, even after both sides agree.
import { ApiError } from "./checks.ts";
import { newTag } from "./tags.ts";
import { closed } from "./social-writes.ts";
import type { AccountsStore, ApiRequest, Message } from "./types.ts";

const codePattern =
  /^STEAM-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/;
const action = "steam-approve";
const expired: () => never = () => {
  throw new ApiError("pair-expired", "Start again on Steam.", 409);
};
const linked: () => never = () => {
  throw new ApiError(
    "steam-linked",
    "One of these accounts is already linked.",
    409,
  );
};

// The latest request on each side wins. Even a direct desktop link followed
// by Disconnect must leave earlier phone approvals unusable.
const desktop = (identity: string) => ({ pk: "steam#" + identity, sk: "pair" });
const phone = (id: string) => ({ pk: "acct#" + id, sk: "steam-pair" });
export const clearReservations = (id: string, identity: string) =>
  [desktop(identity), phone(id)].map((key) => ({ ...key, remove: true }));
const unlinked = (pk: string, sk: string) => ({
  pk,
  sk,
  absent: true,
  remove: true,
});

export function steamPairing({
  store,
  tags,
  flags,
  steamTicket,
  linkProof,
  proofChecks,
  newBinding,
  signedIn,
  within,
  netKey,
  seconds,
  random,
  hash,
  sameHash,
  json,
  did,
}: {
  store: AccountsStore;
  tags: {
    assign: (...args: any[]) => any;
    gameTags: (...args: any[]) => any;
    resolve: (...args: any[]) => any;
    retire: (...args: any[]) => any;
    tagFor: (...args: any[]) => any;
  };
  flags: {
    accountRecovery?: boolean;
    appleCreate?: boolean;
    appleLink?: boolean;
    appleSignIn?: boolean;
    appleWeb?: boolean;
    steamPair?: boolean;
  };
  steamTicket: (...args: any[]) => any;
  linkProof: (...args: any[]) => any;
  proofChecks: (...args: any[]) => any;
  newBinding: (...args: any[]) => any;
  signedIn: (...args: any[]) => any;
  within: (...args: any[]) => any;
  netKey: (...args: any[]) => any;
  seconds: () => number;
  random: (size: number) => Buffer;
  hash: (...args: any[]) => any;
  sameHash: (...args: any[]) => any;
  json: (...args: any[]) => any;
  did: (...args: any[]) => any;
}) {
  const requestKey = (code: string) => "steam-pair#" + hash("steam-code", code);
  const pollHash = (poll: string) => hash("steam-poll", poll);
  async function start(req: ApiRequest, msg: Message) {
    await within("steam-start", netKey(req), 10);
    const {
      provider: { identity },
    } = await steamTicket(req, msg);
    const face = newTag().slice(1);
    const code = "STEAM-" + face.slice(0, 4) + "-" + face.slice(4);
    const pk = requestKey(code);
    const poll = random(32).toString("base64url");
    const ph = pollHash(poll);
    const exp = seconds() + 600;
    if (
      !(await store.atomic([
        unlinked("steam#" + identity, "acct"),
        { put: { pk, sk: "request", identity, ph, exp }, absent: true },
        { put: { ...desktop(identity), ph, exp } },
      ]))
    )
      linked();
    return json(201, { code, poll, expires: exp * 1000, every: 5 });
  }

  async function handle(req: ApiRequest, step: string, msg: Message) {
    if (flags.steamPair !== true)
      throw new ApiError("unavailable", "Steam pairing is unavailable.", 503);
    if (step === "start") return start(req, msg);
    const byPhone =
      step === "approve" || (step === "cancel" && msg.poll === undefined);
    let proof, player;
    if (byPhone) {
      await within("steam-guess", netKey(req), 60);
      if (step === "approve") {
        proof = await linkProof(req, msg.account, action);
        await within("steam-approve", hash("acct", proof.id), 10);
      } else {
        player = await signedIn(req);
        if (player.id !== msg.account) expired();
      }
    } else {
      await within("steam-check", netKey(req), 1500);
      if (
        req.headers?.origin ||
        typeof msg.poll !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(msg.poll)
      )
        expired();
    }
    if (typeof msg.code !== "string" || !codePattern.test(msg.code)) expired();
    const pk = requestKey(msg.code);
    const pair = await store.get(pk, "request");
    if (!pair || (!byPhone && !sameHash(pair.ph, pollHash(msg.poll))))
      expired();
    const { identity, ph } = pair;
    const key = desktop(identity);
    const current = { ...key, equals: { ph }, live: true };
    const guard = { pk, sk: "request", equals: { ph }, live: true };

    if (step === "approve") {
      if (pair.tag) expired();
      const account = "acct#" + proof.id;
      const tag = (await store.get(account, "tag"))?.tag;
      if (!tag) expired();
      if (await store.get(account, "steam")) linked();
      // Never extend a proof by the time the phone spent entering the code.
      const exp = Math.min(pair.exp!, proof.proofAt + 600);
      if (
        !(await store.atomic([
          ...proofChecks(proof, action),
          unlinked(account, "steam"),
          { ...current, set: { exp } },
          { put: { ...phone(proof.id), ph, proof, exp } },
          { ...guard, missing: ["tag"], set: { tag, exp } },
        ]))
      )
        expired();
      return json(200, { approved: true, expires: exp * 1000 });
    }

    if (step === "cancel") {
      if (byPhone && (!pair.tag || pair.tag !== player.acct.tag)) expired();
      // The phone pointer has a TTL. Never remove a later approval.
      if (
        !(await store.atomic([
          { ...current, remove: true },
          { ...guard, remove: true },
        ]))
      )
        expired();
      return json(200, { cancelled: true });
    }

    if ((await store.get(key.pk, key.sk))?.ph !== ph) expired();
    if (!pair.tag) {
      if (step !== "poll") expired();
      return json(200, { waiting: true });
    }
    // Only the public tag leaves the account partition. Deletion retires
    // the tag and erases the session reference with the rest of the account.
    const target = await tags.resolve(pair.tag);
    if (target?.kind !== "player") expired();
    const owner = "acct#" + target.acct;
    const approval = await store.get(owner, "steam-pair");
    if (approval?.ph !== ph) expired();
    const { id, sk, gen, appleProof, epoch } = approval!.proof;
    if (step === "poll") {
      const [session, active, gone, card, apple] = await Promise.all([
        store.get(owner, sk),
        store.get(owner, "active"),
        closed(store, id),
        store.get(owner, "card"),
        appleProof && store.get(owner, "apple"),
      ]);
      if (
        !session ||
        (active?.gen ?? 0) !== gen ||
        gone ||
        pair.exp! <= seconds() ||
        (appleProof &&
          (apple?.identity !== appleProof ||
            apple.epoch !== epoch ||
            apple.inactive ||
            apple.closing))
      )
        expired();
      return json(200, { name: card?.name ?? null, tag: pair.tag });
    }

    if (step !== "finish" || msg.confirm !== pair.tag) expired();
    const { provider } = await steamTicket(req, msg);
    if (provider.identity !== identity) {
      await store.atomic([
        { ...current, remove: true },
        { ...guard, remove: true },
      ]);
      throw new ApiError("account-changed", "The Steam user changed.", 409);
    }
    // Valve may take seconds to respond. Check everything again in the
    // transaction, including the session and both unoccupied link slots.
    if (
      !(await store.atomic([
        ...proofChecks(approval!.proof, action),
        { ...guard, equals: { ph, tag: msg.confirm }, remove: true },
        ...clearReservations(id, identity).map((op) => ({
          ...op,
          live: true,
          equals: { ph },
        })),
        ...newBinding(id, provider),
      ]))
    )
      expired();
    return json(200, { linked: true });
  }

  return async (req: ApiRequest, step: string, msg: Message) => {
    try {
      const reply = await handle(req, step, msg);
      did("steam-pair", { step, outcome: "ok" });
      return reply;
    } catch (error) {
      did("steam-pair", { step, outcome: "refused" });
      throw error;
    }
  };
}
