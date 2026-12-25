// State and nonce travel to Apple. The verifier stays on the initiating
// device, outside redirects. Only the server chooses audience and intent.
import { ApiError } from "./checks.ts";

const unavailable = () => {
  throw new ApiError("unavailable", "Apple sign-in is unavailable.", 503);
};
const expired = () => {
  throw new ApiError("expired", "Start again with Apple.", 404);
};
const changed = () => {
  throw new ApiError("account-changed", "The signed-in player changed.", 409);
};
const opaque = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

export function appleFlow({
  service,
  flags,
  store,
  apple,
  random,
  seconds,
  hash,
  sessionOf,
  linkProof,
  json,
}: {
  service?: any;
  flags?: any;
  store?: any;
  apple?: any;
  random?: any;
  seconds?: any;
  hash?: any;
  sessionOf?: any;
  linkProof?: any;
  json?: any;
}) {
  const secret = () => random(32).toString("base64url");
  const key = (state, verifier) =>
    "apple-flow#" + hash("apple-flow", state + "." + verifier);

  async function player(req, intent, account, sk?) {
    if (intent === "link") {
      if (flags.appleLink !== true) unavailable();
      const proof = await linkProof(req, account, "apple-link");
      if (sk && proof.sk !== sk) changed();
      return proof;
    }
    if (intent !== "sign-in" || flags.appleSignIn !== true) unavailable();
    if (await sessionOf(req)) changed();
    return null;
  }

  return async function handle(req, operation, msg) {
    if (!service) unavailable();
    const origin = req.headers?.origin ?? "";
    const platform = origin ? "web" : "app";
    // The web client has its own rollout. Still allow disposal of previously
    // issued state. Provider notifications have a separate route.
    if (origin && operation !== "cancel" && flags.appleWeb !== true)
      unavailable();
    if (operation === "challenge") {
      const proof = await player(req, msg.intent, msg.account);
      const client = await service.client(platform);
      const state = secret(),
        verifier = secret(),
        nonce = secret();
      const exp = seconds() + 300;
      if (
        !(await store.put(
          {
            pk: key(state, verifier),
            sk: "challenge",
            exp,
            origin,
            platform,
            audience: client.audience,
            nonce,
            intent: msg.intent,
            ...(proof ? { account: proof.id, session: proof.sk } : {}),
          },
          { ifAbsent: true },
        ))
      )
        unavailable();
      return json(200, {
        state,
        verifier,
        nonce,
        expires: exp * 1000,
        ...client,
      });
    }
    if (!opaque(msg.state) || !opaque(msg.verifier)) expired();
    const pk = key(msg.state, msg.verifier);
    if (operation === "cancel") {
      await store.atomic([
        { pk, sk: "challenge", remove: true },
        { pk, sk: "choice", remove: true },
      ]);
      return json(200, { cancelled: true });
    }
    const sk = operation === "verify" ? "challenge" : "choice";
    const flow = await store.get(pk, sk);
    if (!flow || flow.origin !== origin) expired();
    const proof = await player(req, flow.intent, flow.account, flow.session);
    if (sk === "challenge") {
      // Reserve before calling Apple. Cancellation during the exchange must
      // prevent both a session and a pending choice.
      if (
        !(await store.atomic([
          {
            pk,
            sk,
            equals: { nonce: flow.nonce },
            missing: ["busy"],
            set: { busy: true },
          },
        ]))
      )
        expired();
      const verified = await service.exchange(flow, msg);
      if (flow.exp <= seconds()) expired();
      await player(req, flow.intent, flow.account, flow.session);
      if (!proof) {
        const result = await apple.signIn(verified, {
          pk,
          sk,
          equals: { nonce: flow.nonce },
          remove: true,
        });
        if (result) return result;
      }
      const canCreate =
        !proof &&
        flags.appleCreate === true &&
        (await apple.canCreate(verified));
      const sealed = await service.seal(verified, "apple-choice");
      if (
        flow.exp <= seconds() ||
        !(await store.atomic([
          { pk, sk, equals: { nonce: flow.nonce }, remove: true },
          {
            put: {
              pk,
              sk: "choice",
              origin,
              exp: flow.exp,
              intent: flow.intent,
              sealed,
              ...(proof
                ? { account: proof.id, session: proof.sk }
                : { canCreate }),
            },
            absent: true,
          },
        ]))
      )
        expired();
      return json(
        200,
        proof
          ? { confirm: true, account: proof.id }
          : { unlinked: true, canCreate },
      );
    }
    if (
      operation === "create" &&
      (proof || !flow.canCreate || flags.appleCreate !== true)
    )
      unavailable();
    if (operation === "link" && (!proof || msg.account !== proof.id)) changed();
    const verified = await service.open(flow.sealed, "apple-choice");
    if (flow.exp <= seconds() || !(await store.take(pk, sk))) expired();
    if (operation === "link") return apple.link(proof, verified);
    if (operation === "create") return apple.create(verified);
    expired();
  };
}
