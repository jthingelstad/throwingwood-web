import { phrase, sentence } from "../game/translate.ts";
import { localize } from "../game/messages.ts";
// The lobby's screen (web 3.1.4; the redesign's "A pitch with friends" boards LWait,
// LSeatOpen, LSeatPerson, LSeatBot, LMenu, LOptions, LGuest and LTablet; docs/MULTIPLAYER.md
// "The lobby"). Drawn from one view, a signal the Lobby class (src/ui/lobby.ts) keeps up
// to date, so someone joining never interrupts a pick:
//
//   BACK and the pitch menu at the top; the pitch's name and one line of facts
//   ("Park · Open pitch · #K2M8QXRT"); the seats under Us and Them, each a GSeat (an open
//   one says "Join" or "Add"); "This game: ..." and "Watching: ..." at the box's foot; the
//   one note and PLAY (READY for everyone but the host) at the bottom. A tap on anything
//   opens its card (src/ui/look/parts.tsx Card), one at a time.
import { keyNamed } from "../game/inputs.ts";
import { useEffect, useLayoutEffect, useMemo, useRef } from "preact/hooks";
import {
  BigButton,
  Card,
  PopTitle,
  RoundButton,
  BackIcon,
} from "./look/parts.tsx";
import { DomNode } from "./preact/bridge.ts";
import { faceImg } from "./art.ts";
import { lockIcon } from "./pin.ts";
import { nameRow } from "./name-row.ts";
import { THROWS } from "../game/throw-level.ts";
import { optionLabel } from "../net/lobby.ts";
import { OTHER_WORDS } from "../modes/other.ts";
import {
  LOBBY_TEXT as L,
  BOT_LEVELS,
  BOT_PLAYS,
  COMPUTER_ROW,
  KID_SWITCH,
  LEVEL_WORD,
} from "./lobby-words.ts";

const other = (s: any) => (s === "A" ? "B" : "A");

// The keyboard and a card (as the old lobby sheets did; Codex on #474): an opened card
// takes the focus on its close button, since the lobby under it goes inert; when it
// closes and nothing else took the focus (a share card, the profile), the focus goes
// back to what opened it, if that is still on the page.
function useCardFocus(root: any, c: any) {
  const opener = useRef<any>(null);
  const key = c ? `${c.kind}:${c.side ?? ""}:${c.id ?? ""}` : null;
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (key) {
      const at = document.activeElement as HTMLElement;
      if (!opener.current && at && el.contains(at) && !at.closest(".lk-card"))
        opener.current = at;
      el.querySelector(".lk-card .lk-close, .lk-card button")?.focus();
      return;
    }
    const back = opener.current;
    opener.current = null;
    const at = document.activeElement as HTMLElement;
    const lost = !at || at === document.body || el.contains(at);
    if (lost && back?.isConnected) back.focus();
  }, [key]);
}

export function LobbyScreen({
  view,
  card,
  act,
}: {
  view?: any;
  card?: any;
  act?: any;
}) {
  const v = view.value;
  const c = card.value;
  const root = useRef<any>(null);
  useCardFocus(root, c);
  if (!v?.ready) return <div class="lb" data-test="lobby" />;
  const order = v.mySide === "B" ? ["B", "A"] : ["A", "B"];
  return (
    <div class="lb" data-test="lobby" data-scene={v.scene} ref={root}>
      {/* everything under an open card is inert: a modal card, as the old sheets were */}
      <div
        class="lb-under"
        data-test="lobby-under"
        inert={c ? true : undefined}
      >
        <div class="lb-top">
          <RoundButton label={L.back} onClick={act.back} test="lobby-home">
            <BackIcon />
          </RoundButton>
          <RoundButton
            label={L.menu}
            onClick={() => act.open({ kind: "menu" })}
            test="lobby-menu"
          >
            <MenuIcon />
          </RoundButton>
        </div>
        <Head v={v} act={act} />
        <section class="lb-box" data-test="lobby-seats">
          {v.list ? (
            <div class="lb-side lb-us lb-all" data-test="lobby-places">
              <div class="lb-seats">
                {v.list.map((s: any) => (
                  <Seat key={s.id ?? s.key} s={s} v={v} act={act} ring="us" />
                ))}
              </div>
            </div>
          ) : null}
          {(v.list ? [] : order).map((side, i) => (
            <div
              class={`lb-side ${i === 0 ? "lb-us" : "lb-them"}`}
              data-test={`team-${side}`}
              data-side={side}
              key={side}
            >
              <h3 class="lb-side-head" data-test={`team-${side}-word`}>
                {v.word[side]}
              </h3>
              <div class="lb-seats">
                {v.seats[side].map((s: any) => (
                  <Seat
                    key={s.id ?? s.key}
                    s={s}
                    v={v}
                    act={act}
                    ring={i === 0 ? "us" : "them"}
                  />
                ))}
              </div>
            </div>
          ))}
          <div class="lb-box-foot">
            <button
              type="button"
              class="lb-foot-btn lb-game"
              data-test="lobby-game-read"
              onClick={() => act.open({ kind: "options" })}
            >
              {L.game}: <span data-test="lobby-game-line">{v.gameLine}</span>
            </button>
            {/* only while someone watches, you with no seat too (web 3.1.21): no
                "Watching: Nobody" */}
            {v.watchers.length ? (
              <button
                type="button"
                class="lb-foot-btn lb-watching"
                data-test="watchers"
                onClick={() => act.open({ kind: "watchers" })}
              >
                {L.watching}:{" "}
                <span data-test="watchers-names">{v.watchingLine}</span>
              </button>
            ) : null}
          </div>
        </section>
        <Foot v={v} act={act} />
      </div>
      <p
        class="visually-hidden"
        role="status"
        aria-live="polite"
        data-test="lobby-said"
      >
        {v.said}
      </p>
      <Cards c={c} v={v} act={act} />
    </div>
  );
}

function MenuIcon() {
  return (
    <span class="lb-burger" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function Head({ v, act }: { v?: any; act?: any }) {
  const f = v.facts;
  const lock = useLock();
  // FOLLOW (Follow a pitch): null when it is not offered (a guest, a Quick Pitch, a
  // house pitch, your own pitch), else whether you follow it
  const follow =
    v.following == null ? null : (
      <button
        type="button"
        class={`lb-follow${v.following ? " lb-follow-on" : ""}`}
        aria-pressed={v.following ? "true" : "false"}
        disabled={v.followBusy}
        data-test="lobby-follow"
        onClick={act.follow}
      >
        {v.following ? L.following : L.follow}
      </button>
    );
  return (
    <header class="lb-head">
      {v.title ? (
        <PopTitle as="h2" size={40} test="lobby-pitch-name">
          <span data-test="lobby-pitch-name-text">{v.title}</span>
        </PopTitle>
      ) : null}
      <p class="lb-pill" data-test="lobby-head-line">
        {f.words.join(" · ")}
        {f.pin ? (
          <>
            {" · "}
            <span class="lobby-pin">
              <DomNode as="span" class="lobby-lock" node={lock} />
              {L.pin}
            </span>
          </>
        ) : null}
        {f.tag ? (
          <>
            {" · "}
            <span data-test="lobby-pitch-tag">{f.tag}</span>
          </>
        ) : null}
        {v.statusText ? (
          <span class="lobby-status" data-test="lobby-status">
            {" · "}
            {v.statusText}
          </span>
        ) : null}
      </p>
      {follow}
      {v.followSaid ? (
        <p class="lb-follow-said" role="status" data-test="lobby-follow-said">
          {v.followSaid}
        </p>
      ) : null}
      {v.quickNote ? (
        <p class="lb-quick" data-test="lobby-quick-note">
          {L.quickNote}
        </p>
      ) : null}
    </header>
  );
}

function useLock() {
  return useMemo(() => lockIcon(), []);
}

// A face: the card's avatar, a bot's, a guest's grey mark (src/ui/art.ts); with no
// pictures on (social pitches off), the name's first letter.
function Face({
  who,
  name,
  px = 56,
  ring = null,
  test = "seat-face",
}: {
  who?: any;
  name?: any;
  px?: number;
  ring?: any;
  test?: string;
}) {
  const key = JSON.stringify(who ?? null);
  const node = useMemo(() => {
    if (!who) return null;
    const img = faceImg(who, px);
    img.dataset.test = test;
    return img;
  }, [key, px]);
  const cls = `lb-face${who?.bot ? " lb-face-bot" : ""}${ring ? ` lb-ring-${ring}` : ""}`;
  if (!node)
    return (
      <span class={`${cls} lb-face-letter`} style={{ "--px": `${px}px` }}>
        {(name ?? "?").slice(0, 1)}
      </span>
    );
  return (
    <DomNode as="span" class={cls} style={{ "--px": `${px}px` }} node={node} />
  );
}

// The GSeat part: an open seat (dashed, "+", "Join" or "Add") or a taken one (white, a
// face, the name, one line).
function Seat({
  s,
  v,
  act,
  ring,
}: {
  s?: any;
  v?: any;
  act?: any;
  ring?: any;
}) {
  if (s.kind === "open") {
    const joins =
      v.open && !v.isHost && !v.mySide && v.counts[s.side] < v.seatMax;
    return (
      <button
        type="button"
        class="lb-seat lb-seat-open"
        data-test={`seat-open-${s.side}`}
        aria-label={
          v.list
            ? v.mySide
              ? L.fill
              : L.sit
            : `${v.word[s.side]}: ${v.mySide ? L.fill : L.sit}`
        }
        // a guest with no place joins at once; the host's card has the bots too
        onClick={() =>
          joins ? act.sit(s.side) : act.open({ kind: "open", side: s.side })
        }
      >
        <span class="lb-plus" aria-hidden="true">
          +
        </span>
        <span class="lb-fill">{v.mySide ? L.fill : L.sit}</span>
      </button>
    );
  }
  // a computer the race takes along: nobody's to change here (its level is the game's)
  if (s.kind === "fill")
    return (
      <div class="lb-seat lb-seat-taken lb-seat-fill" data-test="seat-fill">
        <Face who={s.face} name={s.name} px={56} />
        <span class="lb-seat-name">{s.name}</span>
        <span class="lb-seat-line">{s.line}</span>
      </div>
    );
  const attrs =
    s.kind === "bot"
      ? {
          "data-test": "seat-bot",
          "data-seat": s.id,
          "data-level": s.shownLevel,
          "aria-label": s.spoken,
        }
      : {
          "data-test": s.kind === "you" ? "lobby-you" : "seat-person",
          "data-member": s.id,
          "data-throw": s.throw ?? undefined,
          "data-ready": s.ready ? "1" : undefined,
        };
  return (
    <button
      type="button"
      class={`lb-seat lb-seat-taken${s.away ? " away" : ""}`}
      onClick={() => act.open({ kind: "seat", id: s.id })}
      {...attrs}
    >
      <Face
        who={s.face}
        name={s.name}
        px={56}
        ring={s.kind === "bot" ? null : ring}
      />
      <span class="lb-seat-name" data-test="player-name">
        {s.name}
      </span>
      <span class="lb-seat-line" data-test="seat-line">
        {s.line}
      </span>
      {s.throwLine ? (
        <span class="lb-seat-throw" data-test="seat-throw" data-throw={s.throw}>
          {s.throwLine}
        </span>
      ) : null}
    </button>
  );
}

// The note and PLAY (the host's) or READY (everyone else's).
function Foot({ v, act }: { v?: any; act?: any }) {
  const hint = hintOf(v);
  const canPlay = v.open && v.players > 0 && v.openSeats === 0 && !v.engineNote;
  return (
    <div class="lb-foot">
      {v.engineNote ? (
        <p class="lb-note lobby-engine" role="status" data-test="lobby-engine">
          {v.engineNote}
        </p>
      ) : null}
      {v.newerOff ? (
        <p class="lb-note" role="status" data-test="lobby-newer">
          {v.newerOff}
        </p>
      ) : null}
      {v.note ? (
        <p class="lb-note" role="status" data-test="lobby-note">
          {v.note}
        </p>
      ) : null}
      {hint ? (
        <p
          class="lb-hint"
          data-test={v.isHost ? "lobby-hint" : "waiting"}
          role="status"
        >
          {hint}
        </p>
      ) : null}
      {v.isHost ? (
        <BigButton
          size="xl"
          test="lobby-start"
          onClick={act.start}
          disabled={!canPlay}
        >
          {L.play}
        </BigButton>
      ) : (
        <ReadyButton v={v} act={act} />
      )}
    </div>
  );
}

function ReadyButton({ v, act }: { v?: any; act?: any }) {
  const on = v.readyMe;
  return (
    <button
      type="button"
      class={`lk-big lk-big-${on ? "plain" : "go"} lk-big-xl lb-ready`}
      data-test="lobby-ready"
      aria-pressed={on ? "true" : "false"}
      disabled={!v.mySide || !v.open}
      onClick={() => act.ready(!on)}
    >
      {on ? `${L.ready} ✓` : L.ready}
    </button>
  );
}

// The one line over PLAY (LWait, LGuest).
export function hintOf(v: any) {
  if (!v.isHost) {
    if (!v.mySide) return null; // the open spots say JOIN themselves
    return v.hostName ? L.starts(v.hostName) : L.hostStarts;
  }
  if (!v.players) return null;
  if (v.openSeats) return L.openSeats(v.openSeats);
  if (v.list?.some((s: any) => s.kind === "fill")) return L.fills;
  if (v.emptySides.length)
    return L.emptySide(v.word[v.emptySides[0]], v.emptyBot);
  const ready = ["A", "B"]
    .flatMap((s) => v.seats[s])
    .filter((s) => s.ready).length;
  return ready ? L.readyCount(ready) : null;
}

// ---------- the cards ----------

function Cards({ c, v, act }: { c?: any; v?: any; act?: any }) {
  if (!c) return null;
  if (c.kind === "menu") return <MenuCard v={v} act={act} />;
  if (c.kind === "options") return <OptionsCard v={v} act={act} />;
  if (c.kind === "watchers") return <WatchersCard v={v} act={act} />;
  if (c.kind === "open") return <OpenSeatCard side={c.side} v={v} act={act} />;
  if (c.kind === "seat") {
    const s =
      ["A", "B"].flatMap((x) => v.seats[x]).find((x) => x.id === c.id) ??
      v.watchers.find((w: any) => w.id === c.id);
    if (!s) return <Gone act={act} />;
    if (s.kind === "bot") return <BotCard s={s} v={v} act={act} />;
    if (s.you || s.kind === "you") return <YouCard s={s} v={v} act={act} />;
    return <PersonCard s={s} v={v} act={act} />;
  }
  return null;
}

// a card whose seat went (they left, a bot removed): closed
function Gone({ act }: { act?: any }) {
  useEffect(() => act.close(), []);
  return null;
}

// LSeatOpen: sit here, invite by link, or (the host's) a bot.
function OpenSeatCard({ side, v, act }: { side?: any; v?: any; act?: any }) {
  const room = v.counts[side] < v.seatMax;
  const sit = v.open && room && (v.list ? !v.mySide : v.mySide !== side);
  const bots = v.isHost && v.open && room && !v.list;
  // only where the tag lets a friend in: an Invite pitch's page has no JOIN (API.md)
  const found = v.mode === "open" || v.mode === "nearby";
  const tag = found && !v.quick && !v.houseOn ? v.pitchTag : null;
  return (
    <Card
      title={L.fillTitle}
      sub={v.list ? null : v.word[side]}
      onClose={act.close}
      test="lobby-seat-open"
    >
      {sit ? (
        <BigButton
          size="lg"
          test={`join-${side}`}
          onClick={() => act.sit(side)}
        >
          {L.sitHere}
        </BigButton>
      ) : null}
      <BigButton
        size="lg"
        kind={sit ? "plain" : "go"}
        test="lobby-invite"
        onClick={act.share}
      >
        {localize("sharePitch.invite")}
      </BigButton>
      {tag ? (
        <p class="lb-card-line" data-test="lobby-tell-tag">
          {L.tellTag} <b>{tag}</b>
        </p>
      ) : null}
      {bots ? (
        <>
          <p class="lb-card-line">{L.orBot}</p>
          <div class="lb-bot-row" data-test="add-bot" data-side={side}>
            {BOT_LEVELS.map(([lv, word]) => (
              <button
                key={lv}
                type="button"
                class="lb-bot-btn"
                data-value={lv}
                data-test={`add-computer-${side}-${lv}`}
                onClick={() => act.addBot(side, lv)}
              >
                {word}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </Card>
  );
}

function WhoHead({
  s,
  line,
  ring,
  nameTest = "lobby-card-name",
}: {
  s?: any;
  line?: any;
  ring?: any;
  nameTest?: string;
}) {
  return (
    <div class="lb-who">
      <Face who={s.face} name={s.name} px={64} ring={ring} test="card-face" />
      <div class="lb-who-words">
        <span class="lb-who-name" data-test={nameTest}>
          {s.name}
        </span>
        {line ? (
          <span class="lb-who-line" data-test="lobby-card-line">
            {line}
          </span>
        ) : null}
      </div>
    </div>
  );
}

const ringOf = (v: any, side: any) =>
  !side ? null : v.list || side === (v.mySide ?? "A") ? "us" : "them";

// LSeatPerson: their profile; for the host MOVE TO the other side and REMOVE.
function PersonCard({ s, v, act }: { s?: any; v?: any; act?: any }) {
  const side = s.side ?? null;
  // a guest has no profile yet: said, and no VIEW PROFILE (the old player sheet's)
  const line = [
    s.about,
    s.tag,
    s.guest ? L.guest : s.throw ? L.throwLine(s.throw) : null,
    side ? (v.list ? null : L.withSide(v.word[side], !!v.mySide)) : L.watching,
  ]
    .filter(Boolean)
    .join(" · ");
  const host = v.isHost && v.open;
  const to = side && !v.list ? other(side) : null;
  return (
    <Card onClose={act.close} test="lobby-person" label={s.name}>
      <WhoHead s={s} line={line} ring={ringOf(v, side)} />
      {v.hasProfile && s.guest ? (
        <p class="lb-card-line" data-test="lobby-no-profile">
          {L.noProfile}
        </p>
      ) : null}
      {v.hasProfile && !s.guest ? (
        <BigButton
          kind="plain"
          size="lg"
          test="lobby-view-profile"
          onClick={() => act.view(s.id)}
        >
          {L.profile}
        </BigButton>
      ) : null}
      {host && to ? (
        <BigButton
          kind="plain"
          size="lg"
          test="member-move"
          onClick={() => act.move(s.id, to)}
        >
          {L.moveTo(v.word[to])}
        </BigButton>
      ) : null}
      {host ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="member-kick"
          onClick={() => act.kick(s.id)}
        >
          {L.remove}
        </button>
      ) : null}
    </Card>
  );
}

// Your own seat: your name (a guest's NEW NAME), your throw, the other side, JUST WATCH.
function YouCard({ s, v, act }: { s?: any; v?: any; act?: any }) {
  const side = v.mySide;
  const to = side && !v.list ? other(side) : null;
  const room = to ? v.counts[to] < v.seatMax : false;
  const line = [
    v.guestYou && v.cardsOn ? L.guest : null,
    side ? (v.list ? null : L.withSide(v.word[side], !!v.mySide)) : L.watching,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card onClose={act.close} test="lobby-you-card" label={s.name}>
      <WhoHead
        s={{ ...s, name: v.youName }}
        line={line}
        ring={ringOf(v, side)}
        nameTest="lobby-you-name"
      />
      {v.canName && !side ? (
        <BigButton
          kind="plain"
          size="md"
          test="lobby-name-shuffle"
          onClick={act.newName}
        >
          {L.shuffleName}
        </BigButton>
      ) : null}
      {v.throws ? (
        <div class="opt lobby-opt" data-test="lobby-opt-throw">
          <span class="opt-label" id="lobby-label-throw">
            {L.yourThrow}
          </span>
          <Seg
            k="throw"
            labelledBy="lobby-label-throw"
            choices={THROWS}
            value={v.throwV}
            onPick={act.setThrow}
          />
        </div>
      ) : null}
      {to && v.open && room ? (
        <BigButton
          kind="plain"
          size="lg"
          test={`join-${to}`}
          onClick={() => act.sit(to)}
        >
          {L.moveTo(v.word[to])}
        </BigButton>
      ) : null}
      {side ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="sit-out"
          onClick={act.sitOut}
        >
          {L.sitOut}
        </button>
      ) : null}
    </Card>
  );
}

// LSeatBot: the level (the host's), DONE, REMOVE BOT.
function BotCard({ s, v, act }: { s?: any; v?: any; act?: any }) {
  const host = v.isHost && v.open;
  return (
    <Card onClose={act.close} test="lobby-bot" label={s.name}>
      <WhoHead
        s={s}
        line={
          s.shownLevel === "kid"
            ? `${L.bot} · ${LEVEL_WORD.kid}`
            : ((BOT_PLAYS as Record<string, any>)[s.level]?.line ?? null)
        }
      />
      {host && s.shownLevel !== "kid" ? (
        <div class="opt lobby-opt" data-test="bot-level">
          <span class="opt-label" id="lobby-label-bot">
            {L.level}
          </span>
          <Seg
            k="level"
            labelledBy="lobby-label-bot"
            choices={BOT_LEVELS}
            value={s.level}
            onPick={(lv: any) => act.setLevel(s.id, lv)}
          />
        </div>
      ) : null}
      <BigButton size="lg" test="bot-done" onClick={act.close}>
        {L.done}
      </BigButton>
      {host ? (
        <button
          type="button"
          class="lb-text-btn"
          data-test="seat-remove"
          onClick={() => act.removeBot(s.id)}
        >
          {L.removeBot}
        </button>
      ) : null}
    </Card>
  );
}

// The Last game row's line: the last match (or "Watch the replay"), then tonight's score.
function lastLine(v: any) {
  const first = v.lastText || (v.replayOn && !v.gamesOn ? L.replayLine : null);
  if (!v.tonightText) return first;
  const tonight = <span data-test="lobby-tonight">{v.tonightText}</span>;
  return first ? (
    <>
      {first} · {tonight}
    </>
  ) : (
    tonight
  );
}

function MenuRow({
  title,
  line,
  go,
  onClick,
  test,
  children,
}: {
  title?: any;
  line?: any;
  go?: any;
  onClick?: any;
  test?: any;
  children?: any;
}) {
  const body = (
    <>
      <span class="lb-row-words">
        <span class="lb-row-title">{title}</span>
        {line ? <span class="lb-row-line">{line}</span> : null}
      </span>
      {go ? <span class="lb-row-go">{go}</span> : null}
      {children}
    </>
  );
  if (!onClick)
    return (
      <div class="lb-row" data-test={test}>
        {body}
      </div>
    );
  return (
    <button type="button" class="lb-row" data-test={test} onClick={onClick}>
      {body}
    </button>
  );
}

// LMenu: everything that is not a seat or PLAY.
function MenuCard({ v, act }: { v?: any; act?: any }) {
  const tag = !v.quick && !v.houseOn ? v.pitchTag : null;
  const sub = [
    v.quick ? L.quickLine : v.mode ? L.modes[v.mode] : null,
    v.maker ? L.madeBy(v.maker) : null,
    // with no name the title is the tag already
    tag === v.title ? null : tag,
  ]
    .filter(Boolean)
    .join(" · ");
  const shuffle =
    !v.list && v.isHost && v.open && v.players >= 2 && v.counts.A && v.counts.B;
  const last = v.replayOn || v.gamesOn || v.lastText || v.tonightText;
  return (
    <Card
      title={v.title ?? L.menu}
      sub={sub || null}
      onClose={act.close}
      test="lobby-menu-card"
    >
      <MenuRow
        title={L.share}
        line={L.shareLine(tag)}
        go={localize("sharePitch.share")}
        onClick={act.share}
        test="share"
      />
      <MenuRow
        title={L.options}
        line={L.optionsLine(v.gameLine)}
        go={v.isHost ? L.edit : L.view}
        onClick={() => act.open({ kind: "options" })}
        test="lobby-options-open"
      />
      {v.ownScene ? (
        <MenuRow
          title={L.changeScene}
          line={v.sceneName}
          go={L.change}
          onClick={act.scene}
          test="lobby-scene-change"
        />
      ) : null}
      {v.pinOn ? (
        <MenuRow
          title={L.pin}
          line={L.pinLine}
          go={v.pinCode ?? L.pinOn}
          test="lobby-pin"
        />
      ) : null}
      {shuffle ? (
        <MenuRow
          title={L.shuffle}
          go={L.shuffleGo}
          onClick={act.shuffleTeams}
          test="lobby-shuffle"
        />
      ) : null}
      {last ? (
        <MenuRow
          title={L.lastGame}
          line={lastLine(v)}
          go={v.gamesOn ? L.games.toUpperCase() : v.replayOn ? L.replay : null}
          onClick={v.gamesOn ? act.games : v.replayOn ? act.replay : null}
          test={
            v.gamesOn
              ? "lobby-games"
              : v.replayOn
                ? "lobby-replay"
                : "lobby-last"
          }
        />
      ) : null}
      {v.otherOn ? (
        <MenuRow
          title={OTHER_WORDS.title}
          line={OTHER_WORDS.row}
          go={OTHER_WORDS.pick}
          onClick={act.other}
          test="lobby-other"
        />
      ) : null}
      {v.cardOn ? (
        <MenuRow
          title={L.card}
          line={L.cardLine}
          go={L.open}
          onClick={act.pitchCard}
          test="lobby-pic"
        />
      ) : null}
    </Card>
  );
}

// LOptions: this game's options, the host's to set, everyone else's to read.
function OptionsCard({ v, act }: { v?: any; act?: any }) {
  const host = v.isHost && v.open;
  return (
    <Card
      title={L.optionsTitle}
      sub={host ? L.optionsSub : v.hostName ? L.setBy(v.hostName) : null}
      onClose={act.close}
      test="lobby-options-sheet"
    >
      <div class="lobby-options" data-test="lobby-options">
        {v.unavailable ? <p class="opt-note">{v.unavailable}</p> : null}
        {v.play?.beta ? (
          <p class="opt-note" data-test="lobby-preview">
            {phrase("Preview")}. {phrase("Moves and balance may change.")}
          </p>
        ) : null}
        {v.list ? null : (
          <Row
            k="sides"
            name={L.sides}
            host={host}
            choices={v.sidesChoices.map(([n, w]: any[]) => [n, w])}
            off={v.sidesChoices
              .filter(([, , o]: any[]) => o)
              .map(([n]: any[]) => n)}
            value={v.sides}
            onPick={act.sides}
          />
        )}
        {v.optRows.map((r: any) =>
          r.k === "computer" ? (
            <ComputerRow key={r.k} r={r} v={v} host={host} act={act} />
          ) : (
            <Row
              key={r.k}
              k={r.k}
              name={L.rows[r.k] ?? r.label}
              host={host}
              choices={r.choices.map(([x, w]: any[]) => [
                x,
                L.values[r.k]?.[x] ?? w,
              ])}
              value={v.options[r.k]}
              note={host ? (L.notes[r.k]?.[v.options[r.k]] ?? null) : null}
              onPick={(x: any) => act.option(r.k, x)}
            />
          ),
        )}
        {(v.newerRows ?? []).map((r: any) => (
          <div
            class="opt lobby-opt lobby-opt-read lobby-opt-newer"
            data-test={`lobby-opt-${r.k}`}
            data-newer="1"
          >
            <span class="lobby-opt-name">{r.label}</span>
            <span class="opt-value">{L.newerValue}</span>
            <p class="opt-note">{L.newerNote(v.newerVersion)}</p>
          </div>
        ))}
        {(v.list ? [] : ["A", "B"])
          .filter((s) => v.counts[s] > 1)
          .map((s) => (
            <TeamName key={s} side={s} v={v} host={host} act={act} />
          ))}
      </div>
      <BigButton size="lg" test="lobby-options-done" onClick={act.close}>
        {L.done}
      </BigButton>
    </Card>
  );
}

function Row({
  k,
  name,
  host,
  choices,
  value,
  note = null,
  onPick,
  off = [],
}: {
  k?: any;
  name?: any;
  host?: any;
  choices?: any;
  value?: any;
  note?: any;
  onPick?: any;
  off?: any[];
}) {
  const id = `lobby-label-${k}`;
  if (host)
    return (
      <div class="opt lobby-opt" data-test={`lobby-opt-${k}`}>
        <span class="opt-label" id={id}>
          {name}
        </span>
        <Seg
          k={k}
          labelledBy={id}
          choices={choices}
          value={value}
          onPick={onPick}
          off={off}
        />
        {note ? <p class="opt-note">{note}</p> : null}
      </div>
    );
  const word =
    choices.find(([x]: any[]) => x === value)?.[1] ??
    (k === "sides" ? String(value) : optionLabel(k, value));
  return (
    <div class="opt lobby-opt lobby-opt-read" data-test={`lobby-opt-${k}`}>
      <span class="lobby-opt-name">{name}</span>
      <span class="opt-value">{word}</span>
    </div>
  );
}

// The Computer row (docs/SYSTEM.md "Computer seats"): "An empty side plays as" while a
// side has nobody; "Kid match" Off/On with no empty side and a seat on the pitch.
function ComputerRow({
  r,
  v,
  host,
  act,
}: {
  r?: any;
  v?: any;
  host?: any;
  act?: any;
}) {
  const value = v.options.computer;
  const form = v.computerRow;
  const id = "lobby-label-computer";
  let bar;
  if (form === "empty")
    bar = host ? (
      <Seg
        k="computer"
        labelledBy={id}
        choices={r.choices}
        value={value}
        onPick={(x: any) => act.option("computer", x)}
      />
    ) : (
      <span class="opt-value">
        {r.choices.find(([x]: any[]) => x === value)?.[1] ??
          optionLabel("computer", value)}
      </span>
    );
  else
    bar = host ? (
      <Seg
        k="computer-kid"
        labelledBy={id}
        choices={KID_SWITCH}
        value={value === "kid" ? "on" : "off"}
        onPick={(x: any) => act.option("computer", x === "on" ? "kid" : "club")}
      />
    ) : (
      <span class="opt-value">
        {value === "kid" ? phrase("On") : phrase("Off")}
      </span>
    );
  return (
    <div
      class={`opt lobby-opt${host ? "" : " lobby-opt-read"}`}
      data-test="lobby-opt-computer"
      data-form={form}
    >
      <span class={host ? "opt-label" : "lobby-opt-name"} id={id}>
        {COMPUTER_ROW[form]}
      </span>
      {bar}
    </div>
  );
}

// A side of several plays under a team name: the host's name row, else the name.
function TeamName({
  side,
  v,
  host,
  act,
}: {
  side?: any;
  v?: any;
  host?: any;
  act?: any;
}) {
  const name = v.teamNames[side];
  const valid = useMemo(() => {
    try {
      return !!act.names?.valid("team", name)?.ok;
    } catch {
      return false;
    }
  }, [name]);
  const row = useMemo(
    () =>
      host && valid
        ? nameRow({
            names: act.names,
            kind: "team",
            text: name,
            label: sentence`${v.word[side]}'s name`,
            key: `team-${side}-name`,
            onChange: (t: any) => act.teamName(side, t),
          })
        : null,
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- a new row would drop the typing; the effect below hands it the name
    [host, valid, side],
  );
  useEffect(() => {
    row?.set(name);
  }, [row, name]);
  return (
    <div class="opt lobby-opt" data-test={`team-${side}-name-box`}>
      <span class="opt-label">{L.teamName(v.word[side])}</span>
      {row ? (
        <DomNode node={row.el} />
      ) : (
        <p class="team-title" data-test={`team-${side}-name-text`}>
          {name}
        </p>
      )}
    </div>
  );
}

// Watching: everyone on the pitch with no seat, a row each.
function WatchersCard({ v, act }: { v?: any; act?: any }) {
  return (
    <Card
      title={L.watchingTitle(v.watchers.length)}
      onClose={act.close}
      test="watchers-card"
    >
      {v.watchers.map((w: any) => (
        <button
          type="button"
          class="lb-row lb-watcher"
          data-test="watcher"
          data-member={w.id}
          data-you={w.you ? "1" : undefined}
          onClick={() => act.open({ kind: "seat", id: w.id })}
        >
          <Face who={w.face} name={w.name} px={40} test="watcher-face" />
          <span class="lb-row-words">
            <span class="lb-row-title">{w.name}</span>
            {w.you ? <span class="lb-row-line">{L.you}</span> : null}
          </span>
        </button>
      ))}
    </Card>
  );
}

// The segmented bar (src/ui/seg.ts) as a component: the same markup, so the rows read
// and test as every other bar does, and the same keyboard: one Tab stop, the chosen
// part; the arrow keys, Home and End move the choice and pick as they go, skipping a
// part that is off.
const NEXT = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
export function Seg({
  k,
  choices,
  value,
  onPick,
  labelledBy,
  off = [],
}: {
  k?: any;
  choices?: any;
  value?: any;
  onPick?: any;
  labelledBy?: any;
  off?: any[];
}) {
  const cur = choices.some(([x]: any[]) => x === value)
    ? value
    : choices[0]?.[0];
  const bar = useRef<any>(null);
  // the Tab stop: the chosen part, or the first part on when the chosen one is off
  // (Codex on #474: Sides at 1 v 1 with two on a side)
  const stop = off.includes(cur)
    ? (choices.find(([x]: any[]) => !off.includes(x))?.[0] ?? cur)
    : cur;
  function onKey(e: any) {
    const on = choices
      .map(([x]: any[]) => x)
      .filter((x: any) => !off.includes(x));
    if (!on.length) return;
    const i = on.indexOf(cur);
    let j: any = null;
    if (e.key in NEXT) {
      j =
        i < 0
          ? 0
          : (i + (NEXT as Record<string, any>)[e.key] + on.length) % on.length;
    } else if (keyNamed("first", e)) j = 0;
    else if (keyNamed("last", e)) j = on.length - 1;
    if (j === null) return;
    e.preventDefault();
    const v = on[j];
    bar.current
      ?.querySelector(`[data-value="${CSS.escape(String(v))}"]`)
      ?.focus();
    if (v !== cur) onPick?.(v);
  }
  return (
    <div
      ref={bar}
      class="seg"
      role="radiogroup"
      data-key={k}
      aria-labelledby={labelledBy}
      onKeyDown={onKey}
    >
      {choices.map(([x, w]: any[]) => (
        <button
          type="button"
          class="seg-btn"
          role="radio"
          aria-checked={String(x === cur) as "true" | "false"}
          tabIndex={x === stop ? 0 : -1}
          data-value={x}
          disabled={off.includes(x)}
          onClick={() => x !== cur && onPick?.(x)}
        >
          {w}
        </button>
      ))}
    </div>
  );
}
