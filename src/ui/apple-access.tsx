import { phrase, sentence } from "../game/translate.ts";
import { language } from "../game/language.ts";
import { table } from "../languages/index.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { appleAttempt, APPLE_BUTTON } from "../net/apple.ts";
import { socialOn } from "../net/social.ts";

function failure(error: Record<string, any>) {
  if (error?.code === "email-required")
    return phrase(
      "Sign in again by email, then return to Settings within ten minutes.",
    );
  if (error?.status === 409)
    return phrase(
      "Check your player. Sign in with your existing email to keep your games.",
    );
  if (error?.code === "expired")
    return phrase("That Apple request expired. Try again.");
  if (
    ["popup_closed_by_user", "user_cancelled_authorize"].includes(error?.error)
  )
    return phrase("Apple sign-in cancelled.");
  return phrase(
    "Couldn’t continue with Apple. Allow pop-ups and try again, or use email.",
  );
}

// One instance per sign-in sheet or selected player. Nothing survives
// dismissal. The server binds the link to this session and player again.
export function AppleAccess({
  api,
  account,
  onSignedIn,
  onLinked,
  onBusy,
  onEmail,
}: {
  api?: any;
  account?: any;
  onSignedIn?: any;
  onLinked?: any;
  onBusy?: any;
  onEmail?: any;
}) {
  const attempt = useRef<any>(null);
  const [round, retry] = useState(0);
  const [step, show] = useState("preparing");
  const [message, say] = useState("");
  const [canCreate, allow] = useState(false);
  function failed(e: any) {
    attempt.current?.cancel();
    onBusy?.(false);
    say(failure(e));
    show("retry");
  }
  useEffect(() => {
    const next = appleAttempt(api, account);
    attempt.current = next;
    let live = true;
    next.prepare().then(
      () => {
        if (live) show("ready");
      },
      (e) => {
        if (live) failed(e);
      },
    );
    return () => {
      live = false;
      next.cancel();
      attempt.current = null;
    };
  }, [round, account?.id]);

  function reset() {
    attempt.current?.cancel();
    attempt.current = null;
    onBusy?.(false);
    say("");
    show("preparing");
    retry((n) => n + 1);
  }
  async function send(confirm: boolean) {
    const active = attempt.current;
    if (!active) return;
    onBusy?.(true);
    show(confirm ? "saving" : "popup");
    try {
      const reply = await (confirm ? active.confirm() : active.authorize());
      if (active !== attempt.current) return;
      if (reply.account) return onSignedIn(reply.account);
      if (reply.linked) return await onLinked();
      allow(reply.canCreate && socialOn("appleCreate"));
      show(reply.confirm ? "confirm" : "choice");
    } catch (error) {
      if (active === attempt.current) failed(error);
    }
  }
  const action = (label: string | null | undefined, fn: any, test: string) => (
    <button
      type="button"
      class="btn apple-action"
      data-test={"apple-" + test}
      onClick={fn}
    >
      {phrase(label)}
    </button>
  );
  return (
    <div class="apple-access" data-test="apple-access">
      {step === "preparing" && (
        <p role="status">{phrase("Preparing Apple sign-in…")}</p>
      )}
      {step === "ready" && (
        <>
          {account && (
            <p>
              {phrase("Link Apple to")} {account.card?.name} {account.tag}.
            </p>
          )}
          <button
            type="button"
            class="apple-button"
            data-test="apple-start"
            onClick={() => send(false)}
          >
            <img
              referrerPolicy="no-referrer"
              width="260"
              height="44"
              alt={phrase("Continue with Apple")}
              src={
                APPLE_BUTTON +
                "?type=continue&width=260&height=44&color=black&border_radius=8&scale=2&locale=" +
                ((table as Record<string, any>)[language.code].apple ?? "en_US")
              }
            />
          </button>
        </>
      )}
      {step === "popup" && (
        <>
          <p role="status">
            {phrase(
              "Finish in the Apple window. If it didn’t open, allow pop-ups and try again.",
            )}
          </p>
          {action("Cancel", reset, "cancel")}
        </>
      )}
      {step === "saving" && <p role="status">{phrase("Please wait…")}</p>}
      {step === "retry" && (
        <>
          <p role="status">{message}</p>
          {action("Try Apple again", reset, "retry")}
        </>
      )}
      {step === "choice" && (
        <>
          <p>
            {phrase(
              "Already play? Sign in by email, then link Apple in Settings to keep your games.",
            )}
          </p>
          {!canCreate && <p>{phrase("Use email to continue.")}</p>}
          {action(
            "I have a player",
            () => {
              reset();
              onEmail?.();
            },
            "existing",
          )}
          {canCreate && action("Create a player", () => send(true), "create")}
        </>
      )}
      {step === "confirm" && (
        <>
          <p>
            {sentence`Link Apple to ${account.card?.name ?? ""} ${account.tag}? Apple will open this player on other devices.`}
          </p>
          {action("Cancel", reset, "cancel")}
          {action("Link Apple", () => send(true), "link")}
        </>
      )}
    </div>
  );
}
