// Receives signed pitch events and records them in the pitch and match stores.
// The router supplies the original bytes and serializes the acknowledgement.
import { errorLine } from "../log.ts";
import { ApiError, asciiJson } from "./checks.ts";
import { servedEmotes } from "./emotes.ts";
import {
  keptReplay,
  mergeState,
  pushKey,
  readPush,
  signatureValid,
  statePush,
} from "./push.ts";
import { overFacts, startFacts } from "./product.ts";
import { seatAccounts, seatsOfMatch } from "./social.ts";
import type { ApiRequest, PitchStore, Push } from "./types.ts";

const DAY_MS = 24 * 3600 * 1000;

export function createPushReceiver({
  store,
  recordPush,
  backupReplay,
  startVerify = null,
  watch = null,
  secret,
  limits,
  now,
  expiry,
  log,
  did,
}: {
  store: PitchStore;
  recordPush: ((...args: any[]) => any) | null;
  backupReplay: ((...args: any[]) => any) | null;
  startVerify?: ((...args: any[]) => any) | null;
  watch?: Record<string, any> | null;
  secret: (...args: any[]) => any;
  limits?: any;
  now: () => number;
  expiry: (...args: any[]) => any;
  log: (line: Record<string, any>) => void;
  did: (...args: any[]) => any;
}) {
  // how late a push is, in ms: `lag` since the pitch sent this attempt, `wait` from the
  // moment it describes to that attempt (its time in the pitch's outbox, retries and all)
  const pushLine = (p: Push, scope: string, fields: Record<string, any>) => {
    const t = now();
    // when the thing itself happened: a match's end, a pitch's making, else the push's ts
    const at =
      p.topic === "keep" ? p.body.at : p.topic === "open" ? p.made : p.body.ts;
    return {
      event: "push",
      scope,
      push: p.k,
      topic: p.topic,
      pitch: p.pitch,
      made: p.made,
      ...(p.body.variant ? { variant: p.body.variant } : {}),
      ...(Number.isSafeInteger(p.sent)
        ? {
            lag: Math.max(0, t - p.sent),
            ...(Number.isSafeInteger(at)
              ? { wait: Math.max(0, p.sent - at) }
              : {}),
          }
        : {}),
      ...fields,
    };
  };

  async function receive(req: ApiRequest) {
    const raw = req.body;
    if (raw.length > limits.pushBytes)
      throw new ApiError("too-big", "That push is too big.");
    const header = req.headers["x-pitch-signature"];
    // the production Worker names its key (`x-pitch-scope: production`); the dev
    // Worker's scope and the unscoped shared key are retired (API.md "Pushes")
    const scope = req.headers["x-pitch-scope"];
    if (scope === undefined)
      throw new ApiError("bad-signature", "A push names its signing scope.");
    if (scope !== "production")
      throw new ApiError("bad-signature", "Unknown signing scope.");
    const key = await secret({ scope });
    if (!key) throw new ApiError("unavailable", "Pushes are not taken here.");
    if (!signatureValid(raw, header, key))
      throw new ApiError("bad-signature", "That push is not signed.");
    const p = readPush(
      raw.toString("utf8"),
      req.headers["idempotency-key"],
      limits,
    );
    // a read, not a push: the pitch's record for the pitch server, when the pitch opens
    // (API.md "Pushes"). Nothing is kept or counted; null only after a successful read
    // found no record. An unavailable table cannot confirm a legacy room.
    if (p.topic === "record") {
      let record: any = null;
      let failed = !watch;
      if (watch)
        try {
          record = await watch.record(p.body);
        } catch (error) {
          failed = true;
          log(errorLine("record", error));
        }
      if (failed)
        throw new ApiError(
          "unavailable",
          "The pitch's record could not be read.",
        );
      log(pushLine(p, scope, { kept: false, found: record !== null }));
      return { ok: true, pitch: record };
    }
    // the day's pushes, every pitch together (API.md "The day's caps")
    const room = await withinDay(p, raw.length);
    if (room === "full") {
      log(pushLine(p, scope, { kept: false, why: "cap" }));
      return { ok: true, kept: false, why: "cap" };
    }
    if (room === "later") {
      // when the count starts again: the next UTC day, spread over its first ten
      // minutes so the pitches that were turned away do not all come back at once
      const t = now();
      const next = Math.ceil((t + 1) / DAY_MS) * DAY_MS;
      const wait =
        Math.ceil((next - t) / 1000) + Math.floor(Math.random() * 600);
      throw new ApiError(
        "too-many",
        "Enough pushes have come in today. Try again tomorrow.",
        429,
        { "retry-after": String(wait) },
      );
    }
    let recorded: any = null;
    if (p.topic === "lobby") {
      // people came to the lobby: the watchers' pushes (API.md "Watch a pitch"). Sent
      // once by the pitch, never retried, so nothing here fails the push
      let sent: any = null;
      if (watch)
        try {
          sent = await watch.lobby(p.body);
        } catch (error) {
          log(errorLine("watch", error));
        }
      log(
        pushLine(p, scope, {
          kept: sent !== null,
          ...(sent ? sent : { why: "off" }),
        }),
      );
      return { ok: true, ...(sent ? {} : { kept: false, why: "off" }) };
    } else if (p.topic === "turn") {
      // a player a mode's match waits on, told once a turn (API.md "Your turn"). A table
      // that fails fails the push, and the pitch sends it again
      const sent = watch?.turn
        ? await watch.turn({ ...p.body, made: p.made })
        : null;
      log(
        pushLine(p, scope, {
          kept: sent !== null,
          ...(sent ? sent : { why: "off" }),
        }),
      );
      return { ok: true };
    } else if (p.topic === "game") {
      // what the pitch plays now, on its record: the newest pick stands. A table that
      // fails fails the push, and the pitch sends it again
      const kept = watch?.picked ? await watch.picked(p.body) : null;
      log(
        pushLine(
          p,
          scope,
          watch?.picked ? { kept } : { kept: false, why: "off" },
        ),
      );
      return { ok: true };
    } else if (p.topic === "removed") {
      // the host took a player off: their follow goes. A table that fails fails the
      // push, and the pitch sends it again
      if (watch?.removed) await watch.removed(p.body);
      log(
        pushLine(p, scope, watch?.removed ? {} : { kept: false, why: "off" }),
      );
      return { ok: true };
    } else if (p.topic === "tally") {
      // the emotes sent between matches, due before a `keep` carried them (API.md
      // "Emotes"): counted once a push key; a count that fails fails the push, and the
      // pitch sends it again
      if (!watch?.countEmotes) {
        log(pushLine(p, scope, { kept: false, why: "off" }));
        return { ok: true, kept: false, why: "off" };
      }
      const counted = p.body.tally
        ? await watch.countEmotes({
            pitch: p.pitch,
            made: p.made,
            k: p.k,
            tally: p.body.tally,
          })
        : { accounts: 0, pitch: false };
      log(
        pushLine(p, scope, {
          kept: true,
          // how many accounts' counts were written, and whether the pitch's was
          senders: counted.accounts,
          place: counted.pitch,
        }),
      );
      return { ok: true };
    } else if (p.topic === "open") {
      // not a match: nothing for the games bucket, only the link's preview (30 days)
      recorded = (await store.putOpen(p.pitch, {
        made: p.made,
        host: p.body.host,
        maker: p.body.maker,
        variant: p.body.variant,
        exp: expiry(limits.openTtl),
      }))
        ? "kept"
        : "had";
      if (recorded === "kept" && !p.body.variant) did("pitch-open");
      // a Quick Pitch remembers its first opening (social.ts opened); best effort
      if (watch?.opened)
        try {
          await watch.opened({ pitch: p.pitch, made: p.made });
        } catch (error) {
          log(errorLine("opened", error));
        }
    } else if (p.topic !== "keep") {
      if (!recordPush)
        throw new ApiError("unavailable", "Pushes are not recorded here.");
      recorded = await recordPush({ key: pushKey(p), raw });
      // counted once, the first time the start is recorded, and before the state is
      // folded: a fold that fails is tried again by the pitch, and that try finds the
      // start already recorded, so it would count nothing
      if (p.topic === "start" && recorded === "kept" && !p.body.variant)
        did("match-start", startFacts(p.body.meta, p.body.n, p.body));
      await foldState(p);
      if (p.topic === "act") await keepPosition(p);
      if (p.topic === "start" && p.body.variant && watch)
        await watch.modeStarted({
          variant: p.body.variant,
          pitch: p.pitch,
          made: p.made,
          n: p.body.n,
          started: Number.isSafeInteger(p.body.ts) ? p.body.ts : p.made,
          meta: p.body.meta,
          accounts: p.body.accounts,
        });
      if (p.topic === "act" && p.body.over === true) {
        await store.putFinal(p.pitch, {
          made: p.made,
          n: p.body.n,
          snap: p.body.snap,
          exp: expiry(limits.keepTtl),
        });
        await askVerify(p);
      }
    } else {
      // the emotes sent in the match and between matches (API.md "Emotes"), counted once
      // a push key whatever becomes of the match: a count that fails fails the push, and
      // the pitch sends it again
      if (watch?.countEmotes && (p.body.emotes?.length || p.body.tally))
        await watch.countEmotes({
          pitch: p.pitch,
          made: p.made,
          k: p.k,
          emotes: p.body.emotes ?? [],
          tally: p.body.tally,
        });
      const kept = keptReplay(p.body, limits);
      if (kept.why) {
        // never keepable: taken, so the pitch stops sending it
        log(pushLine(p, scope, { kept: false, why: kept.why }));
        return { ok: true, kept: false, why: kept.why };
      }
      // the backup first, as a start or an action is recorded before it is folded: a
      // backup that fails fails the push, and the pitch sends it again
      if (backupReplay)
        await backupReplay({
          code: p.pitch,
          made: p.made,
          n: p.body.n,
          v: p.body.at,
          hash: kept.hash,
          data: kept.text!,
        });
      recorded = (await store.putKept(p.pitch, {
        made: p.made,
        n: p.body.n,
        v: p.body.at,
        data: kept.text!,
        hash: kept.hash,
        cpu: kept.info!.cpu,
        level: kept.info!.level,
        // each seat's account (PROTOCOL.md section 3b), for badges later: kept with the
        // match, never served (API.md "Records")
        accounts: p.body.accounts,
        // the starter, the series and the seats' commitments, for badges and claims
        // (API.md "Badges"): kept with the match, never served
        badge: p.body.badge,
        // the emotes kept with the match, who sent each taken out: served beside the
        // replay (API.md "Emotes")
        ...(p.body.emotes?.length
          ? { emotes: asciiJson(servedEmotes(p.body.emotes)) }
          : {}),
        social: !!watch,
        ...(p.body.variant
          ? {
              variant: p.body.variant,
              started: Number.isSafeInteger(p.body.started)
                ? p.body.started
                : null,
            }
          : {}),
        exp: expiry(limits.keepTtl),
      }))
        ? "kept"
        : "had";
      if (recorded === "kept" && !p.body.variant)
        did("match-over", overFacts(p.body));
      // (a game mode's match is written once it is whole: askVerify)
      if (
        !p.body.variant &&
        (recorded === "kept" ||
          (watch &&
            (await store.resumeSocial?.(p.pitch, {
              made: p.made,
              n: p.body.n,
              v: p.body.at,
              hash: kept.hash,
            }))))
      ) {
        // the place's games, and its regulars once seats carry accounts
        if (watch)
          await watch.keep({
            pitch: p.pitch,
            at: p.body.at,
            made: p.made,
            n: p.body.n,
            accounts: seatAccounts(p.body),
            // each seat, and the signed-in observers: the players' games log
            seats: seatsOfMatch(p.body.meta, p.body.accounts),
            watched: p.body.watched ?? [],
          });
      }
      await askVerify(p);
    }
    log(pushLine(p, scope, { recorded }));
    return {
      ok: true,
      ...(recorded === "had" ? { duplicate: true } : {}),
    };
  }

  // Every few actions' snapshot, kept for the match's check in sections (API.md "Checked
  // in sections"). One that cannot be written costs the check some time and nothing else,
  // so it never fails the push.
  async function keepPosition(p: Push) {
    const { n, seq, over, snap, variant } = p.body;
    if (!startVerify || over === true || seq % limits.positionEvery) return;
    try {
      await store.putPosition(p.pitch, {
        made: p.made,
        n,
        seq,
        snap,
        exp: expiry(variant ? limits.modeTtl : limits.pitchTtl),
      });
    } catch (error) {
      log(errorLine("position", error));
    }
  }

  // A match's end (either half of its replay): once the match is whole and its result
  // has no verdict, this function is asked to verify it (API.md "Verified results"). On
  // a push sent again too, so an ask that failed is made again; an ask that fails fails
  // the push, and the pitch sends it again.
  //
  // A game mode's match (API.md "Modes") goes on its players' lists first, whatever its
  // check says; nothing of Kubb's (counts, logs, badges, chips) is asked for it.
  async function askVerify(p: Push) {
    if (!startVerify && !p.body.variant) return;
    const item = await store.getGame(p.pitch, p.body.n);
    if (!item || item.made !== p.made || item.sealed) return;
    if (p.body.variant || item.variant) {
      if (!item.variant || !watch) return;
      await watch.modeFinished(p.pitch, item);
    }
    if (!startVerify) return;
    if (item.checked && item.checked.v === item.v) return;
    await startVerify({ pitch: p.pitch, made: p.made, n: p.body.n });
  }

  // One more push of `bytes` on the UTC day's counter (games#<day> | pushes), within
  // pushesPerDay and pushBytesPerDay: "ok", or past them "full" (taken and not kept: the
  // pitch drops it) or, for a match's end or a host's pick, "later" (429 with `retry-after` the start of
  // the next UTC day: the pitch tries it again then, without spending a try, so a real
  // match's last record waits for room rather than going). A match's end has
  // pushFinalReserve more room than the rest. A counter that cannot be written lets the
  // push in: a lost record is worse than one over the count.
  async function withinDay(p: Push, bytes: number) {
    const cap = limits.pushesPerDay ?? null;
    const bytesCap = limits.pushBytesPerDay ?? null;
    if ((cap == null && bytesCap == null) || !store.countPushes) return "ok";
    const final =
      p.topic === "keep" ||
      p.topic === "game" ||
      (p.topic === "act" && p.body.over === true);
    const more = (x: number) =>
      x == null || !final
        ? x
        : Math.floor(x * (1 + (limits.pushFinalReserve ?? 0)));
    const day = new Date(now()).toISOString().slice(0, 10);
    try {
      const ok = await store.countPushes(
        day,
        { cap: more(cap), bytesCap: more(bytesCap), bytes },
        expiry(limits.countTtl),
      );
      if (ok) return "ok";
    } catch (error) {
      log(errorLine("push count", error));
      return "ok";
    }
    return final ? "later" : "full";
  }

  // The pitch's state with this push folded in, written only when it changes; a
  // concurrent write is read again and folded again.
  async function foldState(p: Push) {
    const change = statePush(p);
    for (let tries = 0; tries < 6; tries++) {
      const old = await store.getState(p.pitch);
      const next = mergeState(old, change);
      if (!next) return false;
      const rev = (old?.rev ?? 0) + 1;
      const exp = expiry(
        next.over
          ? limits.keepTtl
          : next.variant
            ? limits.modeTtl
            : limits.pitchTtl,
      );
      if (await store.putState(p.pitch, { ...next, rev, exp }, old?.rev ?? 0))
        return true;
    }
    throw new ApiError("failed", "The pitch's state could not be written.");
  }

  return receive;
}
