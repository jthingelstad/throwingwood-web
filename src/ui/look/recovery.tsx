// Private methods for one signed-in player. The API checks the player and
// session again on every action, including the final confirmation.
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import { useState } from "preact/hooks";
import {
  accountWords,
  cleanCode,
  validCode,
  validEmail,
} from "../../net/account.ts";
import { BigButton, Card } from "./parts.tsx";
import { AppleAccess } from "../apple-access.tsx";
import { canDisconnect, socialOn } from "../../net/social.ts";

const methods = { apple: "Apple", steam: "Steam" };
const errors = wordTable({
  "email-required":
    "Sign in again by email, then return to Settings within ten minutes.",
  "independent-email":
    "Sign in with your recovery email first. An Apple relay needs Apple to keep working.",
  "account-changed":
    "Check the player and email address. Each address can belong to one player.",
  "bad-email": "Use a separate email address that works without Apple.",
  "bad-code": "Check the six digits or go back and request a new code.",
  unavailable: "Couldn’t finish. Try again in a moment.",
});

function Email({
  label,
  email,
  onCopy,
}: {
  label?: any;
  email?: any;
  onCopy?: any;
}) {
  return (
    <div class="lk-recovery-mail">
      <strong>{label}</strong>
      <button
        type="button"
        class="lk-recovery-copy"
        onClick={() => onCopy(email)}
        aria-label={phrase("Copy ") + label.toLowerCase()}
      >
        {phrase("Copy")}
      </button>
      <span>{email}</span>
    </div>
  );
}

export function Recovery({
  model,
  account: a,
  onClose,
}: {
  model?: any;
  account?: any;
  onClose?: any;
}) {
  const [step, setStep] = useState("methods");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, say] = useState("");
  const method = (methods as Record<string, any>)[step];
  const recovery = socialOn("accountRecovery");
  const name = a.card?.name ?? phrase("your player");
  const player = a.tag ? name + " " + a.tag : name;

  function show(to: any, message = "") {
    setStep(to);
    setCode("");
    say(message);
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say(phrase("Email copied."));
    } catch {
      say(phrase("Select the address to copy it."));
    }
  }
  async function manage(key: string) {
    if (busy) return;
    setBusy(true);
    say(phrase("Checking sign-in methods…"));
    try {
      const result = await model.checkDisconnect(a.id, key);
      if (result.ready === true) show(key);
      else if (
        key === "apple" &&
        a.email?.endsWith("@privaterelay.appleid.com")
      )
        say(
          a.recoveryEmail
            ? errors["independent-email"]
            : phrase(
                "Add a recovery email and sign in with it before disconnecting Apple.",
              ),
        );
      else say(errors[result.reason] ?? errors.unavailable);
    } catch (err) {
      say(errors[err.code] ?? accountWords(err));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      if (step === "email") {
        await model.startRecovery(a.id, email.trim());
        show("code");
      } else if (step === "code") {
        await model.verifyRecovery(a.id, email.trim(), cleanCode(code));
        show("methods", phrase("Recovery email verified."));
      } else if (method) {
        await model.disconnect(a.id, step);
        show("methods", method + phrase(" disconnected."));
      }
    } catch (err) {
      say(errors[err.code] ?? accountWords(err));
    } finally {
      setBusy(false);
    }
  }

  const title =
    step === "link"
      ? phrase("Link Apple")
      : step === "methods"
        ? phrase("Sign-in methods")
        : method
          ? phrase("Disconnect ") + method + "?"
          : step === "code"
            ? phrase("Check your email")
            : phrase("Recovery email");
  const disabled =
    busy ||
    (step === "email" &&
      (!validEmail(email) || email.trim().toLowerCase() === a.email)) ||
    (step === "code" && !validCode(code));
  return (
    <Card title={title} test="account-recovery" onClose={busy ? null : onClose}>
      <div class="lk-recovery">
        {step === "link" ? (
          <>
            <AppleAccess
              api={model.appleApi}
              account={a}
              onLinked={async () => {
                await model.appleLinked(a.id);
                show("methods", phrase("Apple linked."));
              }}
            />
            <BigButton
              kind="plain"
              test="apple-back"
              onClick={() => show("methods")}
            >
              {phrase("Back")}
            </BigButton>
          </>
        ) : step === "methods" ? (
          <>
            <p>{player}</p>
            {socialOn("appleLink") && !a.linked?.includes("apple") ? (
              <BigButton
                test="link-apple"
                disabled={busy}
                onClick={() => show("link")}
              >
                {phrase("Link Apple")}
              </BigButton>
            ) : null}
            {a.emailDisabled ? (
              <p>{phrase("Email forwarding is off for this player.")}</p>
            ) : (
              <Email
                label={phrase("Sign-in email")}
                email={a.email}
                onCopy={copy}
              />
            )}
            {a.recoveryEmail ? (
              <Email
                label={phrase("Recovery email")}
                email={a.recoveryEmail}
                onCopy={copy}
              />
            ) : recovery ? (
              <>
                <p>
                  {phrase(
                    "Keep a way back to this player if you lose access to your sign-in email.",
                  )}
                </p>
                <BigButton
                  test="recovery-add"
                  disabled={busy}
                  onClick={() => show("email")}
                >
                  {phrase("Add recovery email")}
                </BigButton>
              </>
            ) : null}
            {a.appleInactive ? (
              <p>{phrase("Apple sign-in is paused.")}</p>
            ) : null}
            {Object.entries(methods).map(([key, label]) =>
              canDisconnect(key) && a.linked?.includes(key) ? (
                <BigButton
                  key={key}
                  kind="plain"
                  test={"manage-" + key}
                  disabled={busy}
                  onClick={() => manage(key)}
                >
                  {sentence`Manage ${label}`}
                </BigButton>
              ) : null,
            )}
          </>
        ) : (
          <>
            {method ? (
              <p>
                {sentence`Disconnect ${method} from ${player}? This signs out devices that use ${method}. Your games, card and chips stay with this player.`}
              </p>
            ) : step === "email" ? (
              <>
                <p>
                  {phrase(
                    "Enter another address you can use without Apple. We’ll send a code to verify it. Your newsletter choice stays the same.",
                  )}
                </p>
                <label>
                  {phrase("Recovery email")}
                  <input
                    autoFocus
                    type="email"
                    autoComplete="email"
                    data-test="recovery-email"
                    maxLength={254}
                    disabled={busy}
                    value={email}
                    onInput={(e) => setEmail(e.currentTarget.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <p>
                  {phrase("Enter the six digits we sent to")}{" "}
                  <strong>{email.trim()}</strong>.
                </p>
                <label>
                  {phrase("Verification code")}
                  <input
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    data-test="recovery-code"
                    maxLength={8}
                    disabled={busy}
                    value={code}
                    onInput={(e) => setCode(e.currentTarget.value)}
                  />
                </label>
              </>
            )}
            <BigButton
              kind="plain"
              test="recovery-back"
              disabled={busy}
              onClick={() => show(step === "code" ? "email" : "methods")}
            >
              {method ? phrase("Cancel") : phrase("Back")}
            </BigButton>
            <BigButton
              kind={method ? "plain" : "go"}
              test="recovery-confirm"
              disabled={disabled}
              onClick={submit}
            >
              {busy
                ? phrase("Please wait…")
                : method
                  ? phrase("Disconnect ") + method
                  : step === "email"
                    ? phrase("Send code")
                    : phrase("Verify email")}
            </BigButton>
          </>
        )}
        {said ? (
          <p role="status" data-test="recovery-status">
            {said}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
