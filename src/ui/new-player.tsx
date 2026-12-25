// Both the code sheet and /signin/ arrive here only after email verification.
// Keep the one-use proof in this view alone. Back always requires a fresh mail.
import { phrase } from "../game/translate.ts";
import { useState } from "preact/hooks";
import { accountWords } from "../net/account.ts";
import { element } from "./preact/bridge.ts";

function NewPlayer({
  api,
  email,
  proof,
  onBack,
  onSignedIn,
}: {
  api?: any;
  email?: any;
  proof?: any;
  onBack?: any;
  onSignedIn?: any;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<any>(null);

  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      const { account } = await api.create({ email, proof });
      onSignedIn(account);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div data-test="new-player">
      <h2 class="display">{phrase("Create a player?")}</h2>
      <p style={{ overflowWrap: "anywhere" }}>
        {phrase("No player uses")} {email}.
      </p>
      <p class="you-muted">
        {phrase("Already play? Go back and try the email you used before.")}
      </p>
      <p class="account-status" role="status">
        {error ? accountWords(error) : ""}
      </p>
      <div class="card-foot">
        <button
          type="button"
          class="btn quiet"
          data-default
          data-test="player-back"
          disabled={busy}
          onClick={onBack}
        >
          {phrase("BACK")}
        </button>
        <button
          type="button"
          class="btn go"
          data-test="player-create"
          disabled={busy || error?.code === "expired"}
          onClick={create}
        >
          {phrase("CREATE PLAYER")}
        </button>
      </div>
    </div>
  );
}

export function offerPlayer(
  card: Record<string, any>,
  props: Record<string, any>,
) {
  const { el } = element(NewPlayer, props);
  card.replaceChildren(el);
  (el as HTMLElement)
    .querySelector<HTMLElement>("[data-default]")!
    .focus({ preventScroll: true });
}
