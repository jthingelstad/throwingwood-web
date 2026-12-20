// /steam/ is the phone side only. The desktop secret never enters this page.
import { useState } from "preact/hooks";
import { mount } from "./preact/bridge.js";
import { openSignIn } from "./account.js";
import { accountWords } from "../net/account.js";

export function steamCode(value) {
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^STEAM[23456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(code)
    ? "STEAM-" + code.slice(5, 9) + "-" + code.slice(9)
    : null;
}

export function bootSteamPair(root, props) {
  const host = document.createElement("div");
  root.append(host);
  mount(SteamPair, { ...props, root }, host);
}

function SteamPair({ api, root, turnstile, home, code: initial }) {
  const [code, setCode] = useState(initial);
  const [account, setAccount] = useState(null);
  const [status, say] = useState("");
  const [busy, wait] = useState(false);
  const [step, show] = useState(!api ? "off" : initial ? "check" : "type");

  function choose(player) {
    setAccount(player);
    say("");
    show(
      !player
        ? "signin"
        : player.linked?.includes("steam")
          ? "linked"
          : "review",
    );
  }
  function signIn() {
    openSignIn(root, { api, turnstile, onSignedIn: choose });
  }
  async function act(action) {
    if (busy) return;
    wait(true);
    say("");
    try {
      if (action === "check") choose(await api.me());
      if (action === "switch") {
        await api.signOut();
        choose(null);
        signIn();
      }
      if (action === "approve") {
        await api.approveSteam(code, account.id);
        show("approved");
      }
      if (action === "cancel") {
        await api.cancelSteam(code, account.id);
        show("cancelled");
      }
    } catch (error) {
      if (error.code === "pair-expired") show("expired");
      else if (action === "approve" && error.code === "steam-linked")
        show("linked");
      else if (action === "approve" && error.code === "email-required")
        show("again");
      else if (action === "approve" && error.code === "signed-out")
        choose(null);
      else if (action === "approve" && !error.status) show("uncertain");
      else say(accountWords(error));
    } finally {
      wait(false);
    }
  }

  function button(label, run, kind = "go") {
    return (
      <button type="button" class={"btn " + kind} disabled={busy} onClick={run}>
        {label}
      </button>
    );
  }
  const cancel = button("Cancel", home, "quiet");
  const switchPlayer = button("Switch player", () => act("switch"), "quiet");
  const homeOnly = button("Home", home);
  const foot = (...actions) => <div class="card-foot">{actions}</div>;
  const player = account && (
    <p class="steam-player">
      <strong>{account.card?.name || "Throwing Wood player"}</strong>{" "}
      {account.tag}
    </p>
  );
  function body() {
    switch (step) {
      case "off":
        return (
          <>
            <p>This sign-in option isn’t available.</p>
            {foot(homeOnly)}
          </>
        );
      case "type":
        return (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const value = steamCode(
                event.currentTarget.querySelector("input").value,
              );
              if (!value)
                return say(
                  "Use the Steam code with two groups of four letters or numbers.",
                );
              setCode(value);
              show("check");
              say("");
            }}
          >
            <label>
              Enter the code shown in the game on Steam.
              <input
                class="account-field"
                aria-label="Steam code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={22}
                placeholder="STEAM-K7QM-3RXT"
              />
            </label>
            {foot(
              cancel,
              <button type="submit" class="btn go">
                Next
              </button>,
            )}
          </form>
        );
      case "check":
        return (
          <>
            <p>
              Only continue if you started this request in the Steam game in
              front of you.
            </p>
            {foot(
              cancel,
              button("Continue", () => act("check")),
            )}
          </>
        );
      case "signin":
        return (
          <>
            <p>Sign in to the Throwing Wood player you want to use on Steam.</p>
            {foot(cancel, button("Sign in", signIn))}
          </>
        );
      case "linked":
        return (
          <>
            {player}
            <p>
              This player already has a Steam account. Check Sign-in methods in
              Settings.
            </p>
            {foot(switchPlayer, homeOnly)}
          </>
        );
      case "again":
        return (
          <>
            {player}
            <p>
              Sign in again with Apple or an email code, then check the player
              before approving.
            </p>
            {foot(
              cancel,
              button("Sign in again", () => act("switch")),
            )}
          </>
        );
      case "review":
        return (
          <>
            {player}
            <p>
              Check that the code matches the Steam game in front of you. Only
              approve a request you started.
            </p>
            <p>
              Once linked, that Steam user can sign in as this player again.
            </p>
            {switchPlayer}
            {foot(
              cancel,
              button("Approve", () => act("approve")),
            )}
          </>
        );
      case "approved":
      case "uncertain":
        return (
          <>
            {player}
            <p>
              {step === "approved"
                ? "Approved on this device."
                : "We couldn’t verify approval. Check the game."}
            </p>
            <p>
              Check the player and Steam user on your game screen. Choose{" "}
              <strong>Link Steam</strong> there to finish.
            </p>
            {foot(
              button("Cancel request", () => act("cancel"), "quiet"),
              homeOnly,
            )}
          </>
        );
      case "cancelled":
        return (
          <>
            <p>Request cancelled. No link was made.</p>
            {foot(homeOnly)}
          </>
        );
      case "expired":
        return (
          <>
            <p>
              This request is no longer available. Check Steam or start again.
              To remove a completed link, use Sign-in methods in Settings.
            </p>
            {foot(homeOnly)}
          </>
        );
    }
  }
  return (
    <div class="scrim">
      <main class="card account-card steam-pair" data-test="steam-page">
        <h1 class="display">{step === "off" ? "Sign in" : "Link Steam"}</h1>
        {code && !["off", "expired", "cancelled"].includes(step) && (
          <p class="steam-code display">{code}</p>
        )}
        {body()}
        <p class="account-status" role="status">
          {busy ? "Checking…" : status}
        </p>
      </main>
    </div>
  );
}
