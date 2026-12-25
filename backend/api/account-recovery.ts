// A recovery code can only add its address to the original player's account.
// It is never a login code, and it has no link that opens on another device.
import { noticeLanguage } from "./account-language.ts";
import { ApiError } from "./checks.ts";
import { isRelay } from "./apple-lifecycle.ts";
import type {
  AccountsStore,
  ApiRequest,
  EmailRow,
  LinkRow,
  Message,
  SignInProof,
} from "./types.ts";

const conflict = () =>
  new ApiError("account-changed", "Check the player and try again.", 409);
const badCode = () =>
  new ApiError("bad-code", "Request a new recovery code.", 400);
const unavailable = () => new ApiError("unavailable", "Try again later.", 503);

export function accountRecovery({
  store,
  flags,
  lifecycle,
  linkProof,
  proofChecks,
  accountOf,
  answer,
  json,
  within,
  startWithin,
  netKey,
  limits,
  hash,
  sameHash,
  emailOf,
  code6,
  random,
  seconds,
  sendMail,
}: {
  store: AccountsStore;
  flags: {
    accountRecovery?: boolean;
    appleCreate?: boolean;
    appleLink?: boolean;
    appleSignIn?: boolean;
    appleWeb?: boolean;
  };
  lifecycle: {
    grant: (...args: any[]) => any;
    held: (...args: any[]) => any;
    heldByApple: (...args: any[]) => any;
    notify: (...args: any[]) => any;
    pause: (...args: any[]) => any;
    retire: (...args: any[]) => any;
    revoke: (...args: any[]) => any;
  };
  linkProof: (...args: any[]) => any;
  proofChecks: (...args: any[]) => any;
  accountOf: (...args: any[]) => any;
  answer: (...args: any[]) => any;
  json: (...args: any[]) => any;
  within: (...args: any[]) => any;
  startWithin: (...args: any[]) => any;
  netKey: (...args: any[]) => any;
  limits?: any;
  hash: (...args: any[]) => any;
  sameHash: (...args: any[]) => any;
  emailOf: (...args: any[]) => any;
  code6: (...args: any[]) => any;
  random: (size: number) => Buffer;
  seconds: () => number;
  sendMail?: (...args: any[]) => any;
}) {
  async function start(req: ApiRequest, proof: SignInProof, email: string) {
    const { id, sk } = proof;
    if (!email || isRelay(email))
      throw new ApiError("bad-email", "Use an independent email address.");
    const pk = "acct#" + id;
    if (await store.get(pk, "recovery")) throw conflict();
    const eh = hash("email", email);
    await startWithin(req, eh);
    await within("mail", "day", limits.mailsPerDay, 24 * 3600);
    const code = code6();
    const th = random(32).toString("base64url");
    const item = {
      pk,
      sk: "recovery-code",
      email,
      th,
      session: sk,
      ch: hash("recovery", th + ":" + code),
      tries: 0,
      exp: seconds() + 600,
    };
    if (
      !(await store.atomic([...proofChecks(proof, "recovery"), { put: item }]))
    )
      throw conflict();
    const language = await noticeLanguage(store, id);
    const mails = {
      en: [
        "Your Throwing Wood recovery code",
        `Your Throwing Wood recovery code is ${code}. Use it only in Settings on the device where you requested it. Never share it. If you did not request this, ignore this message.`,
      ],
      sv: [
        "Din återställningskod för Throwing Wood",
        `Din återställningskod för Throwing Wood är ${code}. Använd den bara i Inställningar på den enhet där du begärde den. Dela aldrig koden med någon. Om du inte har begärt koden kan du bortse från meddelandet.`,
      ],
      de: [
        "Dein Wiederherstellungscode für Throwing Wood",
        `Dein Wiederherstellungscode für Throwing Wood ist ${code}. Gib ihn nur in den Einstellungen des Geräts ein, auf dem du ihn angefordert hast. Teile ihn mit niemandem. Wenn du den Code nicht angefordert hast, ignoriere diese Nachricht.`,
      ],
      es: [
        "Tu código de recuperación de Throwing Wood",
        `Tu código de recuperación de Throwing Wood es ${code}. En el dispositivo donde lo solicitaste, ingrésalo solo en Ajustes. No lo compartas con nadie. Si no lo solicitaste, ignora este correo.`,
      ],
      da: [
        "Din gendannelseskode til Throwing Wood",
        `Din gendannelseskode til Throwing Wood er ${code}. Brug den kun i Indstillinger på den enhed, hvor du bad om den. Del den aldrig med nogen. Hvis du ikke har bedt om koden, kan du se bort fra denne mail.`,
      ],
      fr: [
        "Ton code de récupération Throwing Wood",
        `Ton code de récupération Throwing Wood est ${code}. Saisis-le uniquement dans Réglages, sur l’appareil où tu l’as demandé. Ne le partage avec personne. Si tu n’as rien demandé, ignore cet e-mail.`,
      ],
      nl: [
        "Je herstelcode voor Throwing Wood",
        `Je herstelcode voor Throwing Wood is ${code}. Gebruik de code alleen bij Instellingen op het apparaat waarop je hem hebt aangevraagd. Deel de code met niemand. Heb je geen code aangevraagd? Dan kun je deze e-mail negeren.`,
      ],
    };
    const [subject, text] =
      (mails as Record<string, string[]>)[language] ?? mails.en;
    try {
      await sendMail!({
        to: email,
        subject,
        text,
        html: "<p>" + text + "</p>",
      });
    } catch {
      throw unavailable();
    }
    return json(202, { sent: true });
  }

  async function verify(proof: SignInProof, email: string, code: string) {
    const { id, sk } = proof;
    const pk = "acct#" + id;
    const row = await store.get(pk, "recovery-code");
    if (
      !row ||
      sk !== row.session ||
      email !== row.email ||
      // the try is taken before the code is looked at, as at sign-in (accounts.ts)
      (await store.addTry(pk, row.sk, limits.codeTries, row.th)) === null ||
      typeof code !== "string" ||
      !/^\d{6}$/.test(code) ||
      !sameHash(row.ch, hash("recovery", row.th + ":" + code))
    )
      throw badCode();
    if (
      row.exp <= seconds() ||
      !(await store.atomic([
        ...proofChecks(proof, "recovery"),
        {
          pk,
          sk: row.sk,
          equals: { th: row.th },
          remove: true,
        },
        { put: { pk, sk: "recovery", email }, absent: true },
        {
          put: {
            pk: "email#" + hash("email", email),
            sk: "acct",
            id,
            recovery: true,
          },
          absent: true,
        },
      ]))
    )
      throw conflict();
  }

  // The preview never closes a link or revokes a token. Confirmation must
  // check the current session and the remaining method again.
  async function checkDisconnect(
    req: ApiRequest,
    account: string,
    method: string,
  ) {
    if (!["apple", "steam"].includes(method)) throw conflict();
    const proof = await linkProof(req, account, method + "-disconnect");
    const pk = "acct#" + proof.id;
    const binding = await store.get(pk, method);
    if (!binding) throw conflict();
    if (method === "steam") return { proof, binding };
    const mail = await store.get(pk, "email");
    const backup = await store.get(pk, "recovery");
    if (
      ![mail?.email, backup?.email].some(
        (email) =>
          email &&
          !isRelay(email) &&
          hash("email", email) === proof.emailAddress,
      )
    )
      throw new ApiError(
        "independent-email",
        "Sign in with a separate email address first.",
        403,
      );
    return { proof, binding, mail };
  }

  async function disconnect(
    {
      proof,
      binding,
      mail,
    }: { proof: SignInProof; binding: LinkRow; mail?: EmailRow },
    method: string,
  ) {
    const { id, action } = proof;
    const pk = "acct#" + id;
    const { identity } = binding;
    const match = {
      identity,
      ...(binding.epoch ? { epoch: binding.epoch } : {}),
    };
    const removals: any[] = [
      { pk, sk: method, equals: match, remove: true },
      { pk: method + "#" + identity, sk: "acct", equals: { id }, remove: true },
    ];
    if (method === "apple") {
      // Stop new Apple sessions and token replacement before revocation.
      // A failed revoke keeps the link closed and retryable.
      if (
        !(await store.atomic([
          ...proofChecks(proof, action),
          { pk, sk: method, equals: match, set: { closing: true } },
        ]))
      )
        throw conflict();
      await lifecycle.revoke(id, identity);
      removals.push(...lifecycle.retire(id, identity));
      removals.push(...(await lifecycle.pause(mail?.email)));
    }
    if (!(await store.atomic([...proofChecks(proof, action), ...removals])))
      throw conflict();
  }

  // Whoever can link or use Apple can disconnect it, whichever stage of the
  // rollout is open. The proof of an independent email is checked all the same.
  const canDisconnect = (method: string | undefined) =>
    method === "apple" &&
    (flags.appleLink === true || flags.appleSignIn === true);

  return async function handle(req: ApiRequest, path: string, msg: Message) {
    if (
      flags.accountRecovery !== true &&
      !(path.startsWith("/account/disconnect") && canDisconnect(msg.method))
    )
      throw unavailable();
    await within("verify-net", netKey(req), limits.verifiesPerNetworkHour);
    if (path === "/account/disconnect/check") {
      try {
        await checkDisconnect(req, msg.account, msg.method);
        return json(200, { ready: true });
      } catch (err) {
        if (["independent-email", "email-required"].includes(err.code))
          return json(200, { ready: false, reason: err.code });
        throw err;
      }
    }
    if (path === "/account/disconnect") {
      const checked = await checkDisconnect(req, msg.account, msg.method);
      await disconnect(checked as any, msg.method);
    } else {
      const proof = await linkProof(req, msg.account, "recovery");
      const email = emailOf(msg.email);
      if (path.endsWith("/start")) return start(req, proof, email);
      await verify(proof, email, msg.code);
    }
    return json(200, answer(await accountOf(msg.account, true)));
  };
}
