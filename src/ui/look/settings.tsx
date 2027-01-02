import { phrase, wordTable } from "../../game/translate.ts";
import { CHECK_LABEL, showCheck } from "../controller-check.tsx";
// Settings over the tabs (the canvas's GSettings board; web 3.1.3), opened by the gear
// in the top bar for every player and by You's "Settings and account". The round back
// button and "Settings" on the sky, then white sections of rows, each its label, its
// value and a chevron; a tap opens a centered card with the choices (never a sheet from
// below):
//
//   a guest     Your name: the guest's face, the generated name, SHUFFLE
//   This device Sound, Haptics (on a device that can vibrate: web 3.1.29), Throw side
//   Your games  Throw (the meter's bars), and Using engine for an account given one on
//               trial (src/game/engine-choice.ts)
//   Account     signed in: who, the newsletter, DOWNLOAD MY DATA; SIGN OUT, EVERYWHERE,
//               and DELETE ACCOUNT quiet at the end (src/ui/account.ts accountModel)
//
// and the version at the foot. The same settings are MENU's in a match and the
// /settings/ page's (src/ui/settings.ts settingsCard, deviceRows); the rows here write
// the same prefs (prefsDevice).
//
//   openSettingsTab(host, { dev, model, release, engine, onBack, onClose, onWrong })
//     dev    src/ui/settings.ts prefsDevice
//     model  the account (accountModel), or null while accounts are off
//     engine { row(), pick(mm) }: row() is engineRow's answer, null for most accounts
//   -> { el, close(why) }
import { useEffect, useState } from "preact/hooks";
import { Recovery } from "./recovery.tsx";
import { canDisconnect, socialOn } from "../../net/social.ts";
import { faceImg } from "../art.ts";
import { onProfile } from "../../game/profile.ts";
import { THROWS, throwNote } from "../../game/throw-level.ts";
import { language } from "../../game/language.ts";
import { SETTINGS_TEXT, SIDES, SOUND, languageRow } from "../settings.ts";
import { ACCOUNT_TEXT, NEWSLETTER } from "../account.ts";
import { BigButton, Card } from "./parts.tsx";
import { Art, Chevron, TabPage, mountScreen, useModel } from "./page.tsx";

export const SETTINGS_TAB_TEXT = wordTable({
  title: SETTINGS_TEXT.title,
  back: "Back",
  nameForNow: SETTINGS_TEXT.nameForNow,
  shuffle: SETTINGS_TEXT.shuffle,
  device: "This device",
  games: "Your games",
  account: "Account",
  sound: "Sound",
  haptics: "Haptics",
  side: "Throw side",
  throw: "Throw",
  engine: "Using engine",
  signedInAs: "Signed in as",
  methods: "Sign-in methods",
  email: "Email",
  apple: "Apple",
  steam: "Steam",
  newsletter: ACCOUNT_TEXT.newsletterRow,
  hideBackyard: "Hide my Backyard",
  hideBackyardNote: "Only people with the link can come.",
  download: "Download my data",
  signOut: ACCOUNT_TEXT.signOut,
  everywhere: "EVERYWHERE",
  everywhereLabel: ACCOUNT_TEXT.signOutEverywhere,
  remove: ACCOUNT_TEXT.remove,
});
const T = SETTINGS_TAB_TEXT;

const wordOf = (choices: any[], v: any) =>
  choices.find(([k]) => k === v)?.[1] ?? "";

// One row: the label, the value, the chevron; `test` names it as deviceRows did
function Row({
  label,
  value,
  onClick,
  test,
  locked = null,
}: {
  label?: any;
  value?: any;
  onClick?: any;
  test?: any;
  locked?: any;
}) {
  return (
    <button
      class="lk-set-row"
      type="button"
      data-test={test}
      onClick={onClick}
      disabled={!!locked}
      aria-description={locked || undefined}
    >
      <span class="lk-set-label">{label}</span>
      <span class="lk-set-value" data-test={`${test}-value`}>
        {value}
      </span>
      {locked ? (
        <span class="lk-set-locked" data-test={`${test}-locked`}>
          {locked}
        </span>
      ) : (
        <Chevron size={20} />
      )}
    </button>
  );
}

function Section({
  title,
  children,
  test,
}: {
  title?: any;
  children?: any;
  test?: any;
}) {
  return (
    <section class="lk-set-sec" data-test={test}>
      <h2 class="lk-set-head">{title}</h2>
      <div class="lk-set-rows">{children}</div>
    </section>
  );
}

// A choice's card: one button a choice, the picked one ink; a tap picks it and closes
function Choice({ pick, onClose }: { pick?: any; onClose?: any }) {
  return (
    <Card title={pick.label} onClose={onClose} test={`${pick.test}-pick`}>
      <div class="lk-choices" role="radiogroup" aria-label={pick.label}>
        {pick.choices.map(([v, word]: any[]) => (
          <button
            key={v}
            class="lk-choice"
            type="button"
            role="radio"
            aria-checked={String(v === pick.value) as "true" | "false"}
            data-value={v}
            onClick={() => {
              pick.onPick(v);
              onClose();
            }}
          >
            {word}
          </button>
        ))}
      </div>
      {pick.note ? <p class="lk-card-sub">{pick.note}</p> : null}
    </Card>
  );
}

function GuestName({ dev, redraw }: { dev?: any; redraw?: any }) {
  const shuffle = () => {
    let next: any = null;
    try {
      next = dev.names?.roll("player")?.text ?? null;
    } catch {
      next = null;
    }
    if (typeof next === "string" && next) {
      dev.setName(next);
      redraw();
    }
  };
  return (
    <section class="lk-set-sec lk-set-name" data-test="settings-name-row">
      <h2 class="lk-set-head">{T.nameForNow}</h2>
      <div class="lk-set-guest">
        <Art cls="you-face" make={() => faceImg({}, 40)} keys={[]} />
        <span class="lk-set-guest-name" data-test="settings-name-text">
          {dev.name}
        </span>
        <BigButton kind="plain" onClick={shuffle} test="settings-name-shuffle">
          {T.shuffle}
        </BigButton>
      </div>
    </section>
  );
}

export function Settings({
  dev,
  model,
  release,
  engine,
  onBack,
  onWrong,
}: {
  dev?: any;
  model?: any;
  release?: any;
  engine?: any;
  onBack?: any;
  onWrong?: any;
}) {
  const [, bump] = useState(0);
  const redraw = () => bump((n) => n + 1);
  const [pick, setPick] = useState<any>(null);
  const [manage, setManage] = useState<any>(null);
  useModel(model);
  // signing in or out turns the guest's name row on or off
  useEffect(() => onProfile(redraw), []);
  // A pending, failed or completed save also changes the picker with no language change.
  useEffect(() => language.subscribe(redraw), []);
  const lang = languageRow();
  const activePick =
    pick?.test !== lang.test ? pick : pick.owner === lang.owner ? lang : null;
  const set = (fn: (...args: any[]) => any) => (v: any) => {
    fn(v);
    redraw();
  };
  const choose = (p: any) => () => setPick(p);
  const a = model?.account ?? null;
  const recovery =
    socialOn("accountRecovery") ||
    socialOn("appleLink") ||
    (a?.linked ?? []).some(canDisconnect);
  const methods = [
    (!a?.emailDisabled || a.recoveryEmail) && T.email,
    a?.linked?.includes("apple") && !a.appleInactive && T.apple,
    a?.linked?.includes("steam") && T.steam,
  ]
    .filter(Boolean)
    .join(", ");
  const editing = recovery && a && a.id === manage;
  const using = a ? engine?.row() : null;
  const rows = {
    sound: {
      label: T.sound,
      test: "mute",
      choices: SOUND,
      value: dev.muted ? "off" : "on",
      onPick: set((v: string) => dev.setMuted(v === "off")),
    },
    haptics: dev.setHaptics && {
      label: T.haptics,
      test: "haptics",
      choices: SOUND,
      value: dev.haptics ? "on" : "off",
      onPick: set((v: string) => dev.setHaptics(v === "on")),
    },
    side: {
      label: T.side,
      test: "menu-side",
      choices: SIDES,
      value: dev.meterSide,
      onPick: set((v: any) => dev.setMeterSide(v)),
    },
    throw: {
      label: T.throw,
      test: "menu-throw",
      choices: THROWS,
      value: dev.throwLevel,
      note: throwNote(dev),
      // locked while a match on a pitch runs: the row says why and opens nothing
      locked: dev.throwLocked ?? null,
      onPick: set((v: any) => dev.setThrowLevel(v)),
    },
    engine: using && {
      ...using,
      label: T.engine,
      test: "menu-engine",
      onPick: set((v: string) => engine.pick(v)),
    },
    newsletter: a && {
      label: T.newsletter,
      test: "account-newsletter",
      choices: NEWSLETTER,
      value: a.newsletter ? "on" : "off",
      onPick: (v: string) => model.setNewsletter(v === "on"),
    },
    // (once the api has said whether it is hidden)
    hideBackyard: a &&
      model.backyard && {
        label: T.hideBackyard,
        test: "account-backyard",
        choices: NEWSLETTER,
        value: model.backyard.hidden ? "on" : "off",
        note: T.hideBackyardNote,
        onPick: (v: string) => model.hideBackyard(v === "on"),
      },
  };
  const row = (r: Record<string, any>) => (
    <Row
      label={r.label}
      value={wordOf(r.choices, r.value)}
      onClick={r.locked ? null : choose(r)}
      locked={r.locked}
      test={r.test}
    />
  );
  return (
    <TabPage
      title={T.title}
      test="settings-over"
      cls="lk-settings"
      back={{ label: T.back, onClick: onBack, test: "settings-back" }}
      covered={!!editing}
      over={
        editing ? (
          <Recovery
            key={a.id}
            model={model}
            account={a}
            onClose={() => setManage(null)}
          />
        ) : activePick ? (
          <Choice pick={activePick} onClose={() => setPick(null)} />
        ) : null
      }
    >
      <div class="lk-set" data-test="settings">
        {dev.profile ? null : <GuestName dev={dev} redraw={redraw} />}
        <Section title={T.device} test="settings-device">
          {row(rows.sound)}
          {rows.haptics ? row(rows.haptics) : null}
          {row(rows.side)}
          <Row
            label={phrase(CHECK_LABEL)}
            test="controller-check"
            onClick={() => showCheck()}
          />
        </Section>
        <Section title={T.games} test="settings-games">
          {row(rows.throw)}
          {rows.engine ? row(rows.engine) : null}
          <div lang={language.code}>
            {row(lang)}
            {lang.error ? (
              <p class="lk-said" role="alert" data-test="language-error">
                {lang.error}
              </p>
            ) : null}
            {lang.wrong && onWrong ? (
              <Row
                label={lang.wrong}
                test="translation-wrong"
                onClick={onWrong}
              />
            ) : null}
          </div>
        </Section>
        {a ? (
          <>
            <Section title={T.account} test="settings-account">
              <div class="lk-set-row lk-set-static" data-test="account-email">
                <span class="lk-set-label">{T.signedInAs}</span>
                <span class="lk-set-value">
                  {a.emailDisabled ? (a.recoveryEmail ?? a.tag) : a.email}
                </span>
              </div>
              {recovery ? (
                <Row
                  test="account-methods"
                  label={T.methods}
                  value={methods}
                  onClick={() => setManage(a.id)}
                />
              ) : (
                <div
                  class="lk-set-row lk-set-static"
                  data-test="account-methods"
                >
                  <span class="lk-set-label">{T.methods}</span>
                  <span class="lk-set-value">{methods}</span>
                </div>
              )}
              {rows.hideBackyard ? row(rows.hideBackyard) : null}
              {row(rows.newsletter)}
              <Row
                label={T.download}
                value=""
                onClick={() => model.download()}
                test="account-download"
              />
            </Section>
            <div class="lk-set-acts">
              <BigButton
                kind="plain"
                onClick={() => model.signOut()}
                test="account-signout"
              >
                {T.signOut}
              </BigButton>
              <BigButton
                kind="plain"
                label={T.everywhereLabel}
                onClick={() => model.signOutAll()}
                test="account-signout-all"
              >
                {T.everywhere}
              </BigButton>
            </div>
            <button
              class="lk-set-delete"
              type="button"
              data-test="account-delete"
              onClick={() => model.remove()}
            >
              {T.remove}
            </button>
          </>
        ) : null}
        {model?.said ? (
          <p class="lk-said" role="status" data-test="account-status">
            {model.said}
          </p>
        ) : null}
        {release?.text ? (
          <p class="lk-set-version" data-test="settings-version">
            {release.text}
          </p>
        ) : null}
      </div>
    </TabPage>
  );
}

export function openSettingsTab(
  host: any,
  {
    dev,
    model = null,
    release = null,
    engine = null,
    onBack,
    onClose = null,
    onWrong = null,
  }: {
    dev?: any;
    model?: any;
    release?: any;
    engine?: any;
    onBack?: any;
    onClose?: any;
    onWrong?: any;
  },
) {
  let closed = false;
  const screen = mountScreen(
    host,
    <Settings
      dev={dev}
      model={model}
      release={release}
      engine={engine}
      onBack={onBack}
      onWrong={onWrong}
    />,
    { cls: "lk-screen lk-screen-over" },
  );
  return {
    el: screen.el,
    close(why = "tab") {
      if (closed) return;
      closed = true;
      screen.close();
      onClose?.(why);
    },
  };
}
