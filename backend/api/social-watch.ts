// The push function's part of the social calls (API.md "Watch a pitch", "Pushes"):
// createWatch, which the push function's api builds (core.ts) to send Watch a pitch's
// pushes and count the places' games. Moved whole from social.ts, which re-exports it.
import { noticeLanguage } from "./account-language.ts";
import { errorLine } from "../log.ts";
import { groups } from "./row-groups.ts";
import { shownNameOf } from "../pitch-shown.ts";
import { wordsIn } from "./words/index.ts";
import { createTags, pitchGameTarget, pitchTarget } from "./tags.ts";
import { watchedOf } from "./push.ts";
import { ACCT, logGame, logKey, pad, pitchSource } from "./game-log.ts";
import {
  closed,
  countGame,
  countOf,
  openGate,
  receipt,
} from "./social-writes.ts";
import { createEmotes } from "./emotes.ts";
import { createModeGames, modeGamesOf } from "./mode-games.ts";
import {
  PUSH_TITLE,
  SOCIAL_LIMITS,
  isQuick,
  isRecord,
  listedMode,
  pushText,
  serverRecord,
  syncIndex,
  turnText,
  winnerOf,
} from "./social.ts";
import { hiddenFrom } from "./backyard.ts";
import { hasPin, letIn, rememberLetIn, takeOff } from "./pitch-door.ts";
import { atLeast } from "../reels/tag.ts";
import { TURN_NOTICES_SK, mayFinish } from "./modes-flag.ts";
import { modeScene } from "../pitch-server/variants.ts";
import type {
  AccountsStore,
  DeviceRow,
  Fields,
  ModePolicy,
  PitchStore,
  PlaceRow,
  Row,
  Sides,
} from "./types.ts";

// The major.minor a snapshot says it was played on, or null.
function engineOf(snap: string) {
  try {
    return JSON.parse(snap)?.engine?.match ?? null;
  } catch {
    return null;
  }
}

// The pitch as a notice to `id` names it: a Backyard as its player's, any other by its
// name, else its tag.
function placeIn(place: Row | null, id: string, language: string) {
  const name = shownNameOf(place as PlaceRow) ?? place?.tag ?? null;
  return place?.backyard && name
    ? wordsIn(language).backyard(place.maker === id ? null : name)
    : name;
}

export function createWatch({
  policy,
  store,
  pitches = null!,
  fcm = null, // fcmSender (fcm.ts), or null: no Android pushes go
  apns = null, // apnsSender (accounts-services.ts), or null: no Apple pushes go
  web = null, // webPushSender (webpush.ts), or null: no browser pushes go
  limits = SOCIAL_LIMITS,
  now = Date.now,
  log = () => {},
  did = () => {},
}: {
  policy?: ModePolicy;
  store: AccountsStore;
  pitches: PitchStore;
  fcm?: { send: (...args: any[]) => any } | null;
  apns?: { send: (...args: any[]) => any } | null;
  web?: {
    publicKey?: (...args: any[]) => any;
    send: (...args: any[]) => any;
  } | null;
  limits?: any;
  now?: (...args: any[]) => any;
  log?: (...args: any[]) => any;
  did?: (...args: any[]) => any;
}) {
  const seconds = () => Math.floor(now() / 1000);
  const failed = (where: string, error: any) => log(errorLine(where, error));
  const tags = createTags({ store, now });
  // each platform's sender and the name its failures are logged under
  const SENDERS: Record<string, any[]> = {
    ios: ["apns", apns],
    android: ["fcm", fcm],
    web: ["web-push", web],
  };

  // One notice to each of an account's devices, what became of it added to `out`. A
  // token its service says is no longer good goes, with its owner's row.
  async function send(
    devices: DeviceRow[],
    notice: { pitch: string; text: string; title: string; ttl?: number },
    out: {
      android?: number;
      apple?: number;
      devices: number;
      gone: number;
      pushed: number;
      watchers?: number;
      web: number;
    },
  ) {
    for (const d of devices) {
      const platform = d.platform ?? "ios";
      const [where, sender] = SENDERS[platform];
      let res;
      try {
        res = await sender.send({
          token: d.token,
          sandbox: d.sandbox === true,
          keys: { p256dh: d.p256dh, auth: d.auth },
          ...notice,
        });
      } catch (error) {
        failed(where, error);
        continue;
      }
      if (res.ok) {
        out.devices++;
        (out as Fields)[platform === "ios" ? "apple" : platform]++;
      } else if (res.gone) {
        out.gone++;
        const id = d.pk.slice("acct#".length);
        await store.atomic([
          { pk: d.pk, sk: d.sk, remove: true, equals: { at: d.at } },
          { pk: d.sk, sk: "acct", remove: true, equals: { id } },
        ]);
      } else
        log({
          event: "error",
          error: where,
          status: res.status,
          reason: res.reason,
        });
    }
  }

  // A player came to a pitch's lobby: each follower not on it, not pushed about this
  // pitch in the last hour, gets one push on each of their devices. A token its service
  // says is no longer good goes. Answers what it did, for the push log: counts only.
  async function lobby({
    pitch,
    people,
    accounts = [],
    who = null,
  }: {
    pitch: string;
    people: number;
    accounts?: any[];
    who?: string | null;
  }) {
    const rows = await groups(store, `pitch#${pitch}`, "watcher#", "place");
    const place = rows.find((r) => r.sk === "place") ?? null;
    if (hasPin(place)) await rememberLetIn(store, pitch, accounts, now());
    const watchers = rows
      .filter((r) => r.sk.startsWith("watcher#"))
      .sort((a, b) => a.at - b.at)
      .slice(0, limits.watchersPerJoin);
    const out = {
      watchers: watchers.length,
      pushed: 0,
      devices: 0,
      gone: 0,
      apple: 0,
      android: 0,
      web: 0,
    };
    if (!watchers.length || (!apns && !fcm && !web)) return out;
    const on = new Set(accounts);
    let level: any = null;
    try {
      level = (await pitches?.getState(pitch))?.level ?? null;
    } catch (error) {
      failed("watch state", error);
    }
    const message = {
      people,
      level,
      who,
    };
    const t = seconds();
    for (const w of watchers) {
      const id = w.sk.slice("watcher#".length);
      // never to someone on the pitch: they caused the join, or are in the lobby
      if (on.has(id)) continue;
      // only to a follow by a tap: a watch playing there added before the 3.0 polish
      // (`auto`) is not one (its row may be gone too: the account stopped following)
      // (a Backyard's own player has a `watcher#` row and no follow)
      const own = place?.backyard === true && place.maker === id;
      const follow: Fields | null = own
        ? {}
        : await store.get(`acct#${id}`, `watch#${pitch}`);
      if (!follow || follow.auto === true || (await closed(store, id)))
        continue;
      if (hiddenFrom(place, id)) continue;
      // a follow from before the PIN was asked for, by someone never let in
      if (!(await letIn(store, pitch, place, id))) continue;
      const devices = (await store.query(`acct#${id}`, "device#")).filter(
        (r) =>
          r.sk.startsWith("device#") &&
          SENDERS[r.platform ?? "ios"]?.[1] &&
          // while a game mode is played there, only what can open one
          (!place?.variant || r.platform === "web" || r.modeTurns === true),
      );
      // nothing to push to: the hour is not spent, so a device added later is pushed
      if (!devices.length) continue;
      const language = await noticeLanguage(store, id);
      const text = pushText({
        ...message,
        name: placeIn(place, id, language),
        language,
      });
      if (!(await store.claim(w.pk, w.sk, "pushed", t - limits.watchGap, t)))
        continue;
      out.pushed++;
      await send(devices, { title: PUSH_TITLE, text, pitch }, out);
    }
    did("watch-push", out);
    return out;
  }

  // The host took a player off the pitch: their follow goes (pitch-door.ts).
  const removed = ({ pitch, account }: { pitch: string; account: string }) =>
    takeOff(store, pitch, account, now());

  // A game mode's match waits on a player who is away (the pitch server's `turn` push,
  // API.md "Your turn"): each account of that side is told once for that turn, in its
  // browsers and apps able to open a mode pitch, unless it turned that off or
  // the match has gone on meanwhile. Answers what it did, for the push log.
  async function turn({
    pitch,
    made,
    n,
    seq,
    head,
    accounts,
    variant,
  }: {
    pitch: string;
    made: number;
    n: number;
    seq: number;
    head: number;
    accounts: string[];
    variant: string;
  }) {
    const out: any = { pushed: 0, devices: 0, gone: 0, web: 0 };
    if ((!web && !fcm && !apns) || !accounts.length) return out;
    // the match as its pushes tell it, which may be behind this one; an action past the
    // last this one knew of means somebody has played since
    const state = (await pitches?.getState(pitch)) ?? null;
    if (state && (state.made !== made || state.n > n)) return out;
    if (state?.n === n && state!.seq > head) return out;
    const place = await store.get(`pitch#${pitch}`, "place");
    // when the match began, by the account's own row of it (mode-games.ts)
    const began = async (id: string) =>
      (await store.query(`acct#${id}`, modeGamesOf(variant))).find(
        (r) => r.pitch === pitch && r.made === made && r.n === n,
      )?.started;
    // a match on an engine from before 4.0's goes by the account's own flag alone, as
    // its client does (API.md "Modes")
    const rule =
      policy && atLeast(engineOf(state?.snap), policy.client.engine)
        ? policy
        : policy && { ...policy, listed: [] };
    for (const id of accounts) {
      if (!(await mayFinish(store, id, variant, () => began(id), rule!)))
        continue;
      if ((await store.get(`acct#${id}`, TURN_NOTICES_SK))?.off) continue;
      const devices = (await store.query(`acct#${id}`, "device#")).filter(
        (r) =>
          r.sk.startsWith("device#") &&
          (r.platform === "web" || r.modeTurns === true) &&
          SENDERS[r.platform]?.[1],
      );
      if (!devices.length) continue;
      const language = await noticeLanguage(store, id);
      const text = turnText(placeIn(place, id, language), language);
      const once = {
        pk: `pitch#${pitch}`,
        sk: `turn#${made}#${n}#${seq}#${id}`,
        exp: seconds() + limits.turnTtl,
      };
      if (!(await store.put(once, { ifAbsent: true, guard: openGate(id) })))
        continue;
      out.pushed++;
      // Leave the shape of a browser-only result unchanged.
      for (const d of devices)
        out[d.platform === "ios" ? "apple" : d.platform] ??= 0;
      await send(
        devices,
        { title: PUSH_TITLE, text, pitch, ttl: limits.turnTtl },
        out,
      );
    }
    return out;
  }

  // A failed delivery is retried. Count each effect once, and let a
  // duplicate finish the remaining work after an interrupted keep.
  async function keep({
    pitch,
    at,
    made,
    n,
    accounts = [],
    seats = null,
    watched = [],
  }: {
    pitch: string;
    at: number;
    made: number;
    n: number;
    accounts?: any[];
    seats?: Sides<any> | null;
    watched?: any[];
  }) {
    // the game's tag (API.md "Tags"): every game kept on a pitch, a Quick Pitch's
    // included. One that fails is logged; the backfill gives it.
    let gtag: any = null;
    if (Number.isSafeInteger(made) && Number.isSafeInteger(n))
      try {
        gtag = await tags.assign(pitchGameTarget(pitch, made, n));
      } catch (error) {
        failed("game tag", error);
      }
    try {
      // a Quick Pitch counts its games, and nobody's: it is in no one's pitches
      if (isQuick(await store.get(`pitch#${pitch}`, "place"))) accounts = [];
      const match = receipt(pitch, made, n, at);
      await countGame(store, match, at, pitch);
      for (const id of accounts) {
        await countGame(store, match, at, pitch, id);
        await store.countOnce(
          { pk: `pitch#${pitch}`, sk: `player#${id}`, flag: "counted" },
          { pk: `pitch#${pitch}`, sk: "place", field: "regulars" },
        );
      }
    } catch (error) {
      failed("place tally", error);
      throw error;
    }
    // its row on the list of pitches, with the game counted
    try {
      const place = await store.get(`pitch#${pitch}`, "place");
      if (listedMode(place)) await syncIndex(store, pitch, place, place!.tag);
    } catch (error) {
      failed("list index", error);
      throw error;
    }
    // the game in each player's and watcher's log, and its friends (a Quick Pitch's
    // too: the log is the players', not the pitch's). Its result comes with the verify.
    if (seats && Number.isSafeInteger(made) && Number.isSafeInteger(n))
      try {
        await logGame(store, tags, {
          code: pitch,
          at,
          made,
          n,
          seats,
          gtag,
          watched: watchedOf(watched, limits.watchedMax),
        });
        // the verify may have finished while the rows were written (a last `act` push
        // can verify before the keep is done; it skips rows not written yet, and the
        // keep's own verify then skips a match already checked): read the game again
        // and give the rows its result
        const item = pitches?.getGame ? await pitches.getGame(pitch, n) : null;
        if (
          item?.checked?.ok === true &&
          item.checked.v === item.v &&
          item.made === made
        )
          await verified({ code: pitch, item });
      } catch (error) {
        failed("games log", error);
        throw error;
      }
  }

  // A kept match verified (core.ts verify): who won, on each seat account's row in
  // its log, the claimed seats' too. A row the keep has not written yet is left alone.
  async function verified({
    code,
    item,
  }: {
    code: string;
    item: Record<string, any>;
  }) {
    const winner = winnerOf(item);
    if (!winner || !Number.isSafeInteger(item?.made)) return;
    const sk = logKey(item.v, pitchSource(code, item.made, item.n));
    const sides = new Map<any, any>();
    for (const side of ["A", "B"])
      for (const a of item.accounts?.[side] ?? [])
        if (typeof a === "string" && ACCT.test(a) && !sides.has(a))
          sides.set(a, side);
    const claims = `claim#${pad(item.made, 13)}#${pad(item.n, 4)}#`;
    for (const r of await store.query(`pitch#${code}`, claims))
      if (r.sk.startsWith(claims) && typeof r.acct === "string") {
        const side = r.sk.slice(claims.length, claims.length + 1);
        if ((side === "A" || side === "B") && !sides.has(r.acct))
          sides.set(r.acct, side);
      }
    for (const [id, side] of sides)
      await store.edit(
        `acct#${id}`,
        sk,
        { set: { won: side === winner } },
        { equals: { kind: "pitch" } },
      );
  }

  // The pitch server reads the record when a pitch opens (a signed `record` push):
  // serverRecord, or null for a code with no record.
  async function record({ pitch }: { pitch: string }) {
    const row = await store.get(`pitch#${pitch}`, "place");
    const tag = isRecord(row) ? await tags.tagFor(pitchTarget(pitch)) : null;
    return serverRecord(row, now(), limits.fadeMs, tag);
  }

  // A host picked what the pitch plays (its `game` push; API.md "What a pitch plays"):
  // the record says so from then on, for its card, the lists and the next time the pitch
  // opens. True when this pick is the one that stands, false for one a later pick passed.
  async function picked({
    pitch,
    at,
    pick,
  }: {
    pitch: string;
    at: number;
    pick: {
      variant: string | null;
      game: string | null;
      scene: string | null;
    };
  }) {
    const pk = `pitch#${pitch}`;
    for (let attempt = 0; attempt < 6; attempt++) {
      const row = await store.get(pk, "place");
      if (!isRecord(row)) return false;
      if ((row.picked ?? 0) > at) return false;
      const set: Fields = { picked: at };
      const unset: string[] = [];
      for (const k of ["variant", "game"] as const)
        if (pick[k]) set[k] = pick[k];
        else unset.push(k);
      // no scene named: the first of the mode's own, or Kubb's, never the last game's
      set.scene =
        pick.scene ?? (pick.variant ? modeScene(pick.variant) : null) ?? "day";
      // the games of a pitch that was one mode's until now are that mode's
      const only =
        row.picked === undefined && row.variant ? countOf(row.variant) : null;
      const before = row.games ?? 0;
      if (only && before > 0) set[only] = before;
      const done = await store.edit(
        pk,
        "place",
        { set, unset },
        {
          equals: {
            sk: "place",
            ...(row.picked === undefined ? {} : { picked: row.picked }),
            ...(only && row.games !== undefined ? { games: row.games } : {}),
          },
          missing: row.picked === undefined ? ["picked"] : [],
        },
      );
      if (!done) continue;
      const kept = await store.get(pk, "place");
      await syncIndex(store, pitch, kept, kept?.tag);
      return true;
    }
    throw new Error("the pitch changed during its pick");
  }

  // A pitch was opened (its `open` push): a Quick Pitch remembers its first opening, so
  // the pitch server can tell a Quick Pitch that ended (its room cleared 24 hours after
  // the last person left) from one nobody has opened yet.
  async function opened({ pitch, made }: { pitch: string; made: number }) {
    const row = await store.get(`pitch#${pitch}`, "place");
    if (!isQuick(row) || row!.opened) return;
    await store.edit(
      `pitch#${pitch}`,
      "place",
      { set: { opened: made } },
      { equals: { quick: true }, missing: ["opened"] },
    );
  }

  // A push's emotes counted onto each sender's account and the pitch, once a push key
  // (emotes.ts count, API.md "Emotes")
  const emotes = createEmotes({ store, now, log, did });
  const countEmotes = (push: {
    emotes?: {
      acct?: string;
      by: string;
      d: number;
      id: string;
      s: number;
      seat?: number;
    }[];
    k: string;
    made: number;
    pitch: string;
    tally: Record<string, any> | null;
  }) => emotes.count(push);

  // a game mode's matches, on their players' accounts (API.md "Modes")
  const modeGames = createModeGames({ store, tags, now, log });

  return {
    lobby,
    keep,
    verified,
    record,
    opened,
    picked,
    countEmotes,
    turn,
    removed,
    modeStarted: modeGames.started,
    modeFinished: modeGames.finished,
    modeChecked: modeGames.checked,
    modeHomeChecked: modeGames.homeChecked,
  };
}
