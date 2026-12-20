import { useEffect, useRef, useState } from "preact/hooks";
import { appleAttempt, APPLE_BUTTON } from "../net/apple.js";
import { socialOn } from "../net/social.js";

function failure(error) {
  if (error?.code === "email-required")
    return "Sign in again by email, then return to Settings within ten minutes.";
  if (error?.status === 409)
    return "Check your player. Sign in with your existing email to keep your games.";
  if (error?.code === "expired")
    return "That Apple request expired. Try again.";
  if (
    ["popup_closed_by_user", "user_cancelled_authorize"].includes(error?.error)
  )
    return "Apple sign-in cancelled.";
  return "Couldn’t continue with Apple. Allow pop-ups and try again, or use email.";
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
}) {
  const attempt = useRef(null);
  const [round, retry] = useState(0);
  const [step, show] = useState("preparing");
  const [message, say] = useState("");
  const [canCreate, allow] = useState(false);
  function failed(e) {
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
  async function send(confirm) {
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
  const action = (label, fn, test) => (
    <button
      type="button"
      class="btn apple-action"
      data-test={"apple-" + test}
      onClick={fn}
    >
      {label}
    </button>
  );
  return (
    <div class="apple-access" data-test="apple-access">
      {step === "preparing" && <p role="status">Preparing Apple sign-in…</p>}
      {step === "ready" && (
        <>
          {account && (
            <p>
              Link Apple to {account.card?.name} {account.tag}.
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
              alt="Continue with Apple"
              src={
                APPLE_BUTTON +
                "?type=continue&width=260&height=44&color=black&border_radius=8&scale=2&locale=en_US"
              }
            />
          </button>
        </>
      )}
      {step === "popup" && (
        <>
          <p role="status">
            Finish in the Apple window. If it didn’t open, allow pop-ups and try
            again.
          </p>
          {action("Cancel", reset, "cancel")}
        </>
      )}
      {step === "saving" && <p role="status">Please wait…</p>}
      {step === "retry" && (
        <>
          <p role="status">{message}</p>
          {action("Try Apple again", reset, "retry")}
        </>
      )}
      {step === "choice" && (
        <>
          <p>
            Already play? Sign in by email, then link Apple in Settings to keep
            your games.
          </p>
          {!canCreate && <p>Use email to continue.</p>}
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
            Link Apple to {account.card?.name} {account.tag}? Apple will open
            this player on other devices.
          </p>
          {action("Cancel", reset, "cancel")}
          {action("Link Apple", () => send(true), "link")}
        </>
      )}
    </div>
  );
}
