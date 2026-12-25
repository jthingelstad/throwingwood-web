import type { Need } from "../engine/answers.ts";
import { phrase } from "../game/translate.ts";
import { profileId, profileSignedIn } from "../game/profile.ts";
import {
  engineHasBadges,
  badgesOnCard,
  runBadgeMoment,
} from "../game/badge-flow.ts";
import { knownFrom, momentSelf, momentSeries } from "./badges.ts";
import { fetchReplay } from "../replay/fetch.ts";
import { pitchPayment } from "./pitch-chips.ts";
import { chipsShown } from "./chips.ts";
import { socialOn } from "./social.ts";
import { matchPayment } from "../ui/end-chips.tsx";
import { openBadges } from "../ui/badges-board.ts";
import { sidesIn } from "./sides.ts";

// One result survives a replay of this match. Rejoining a different room,
// leaving, a rematch or a change of account invalidates its outstanding work.
export class PitchResult {
  declare pitch: any;
  declare room: any;
  declare made: any;
  declare owner: any;
  declare n: any;
  declare momentFor: any;
  declare endExtras: any;

  constructor(pitch: Record<string, any>) {
    this.pitch = pitch;
    this.room = pitch.room;
    this.made = pitch.room?.made;
    this.owner = profileId();
    this.n = pitch.local.n;
  }
  current(n: number) {
    const p = this.pitch;
    return (
      p.result === this &&
      p.room === this.room &&
      p.room?.made === this.made &&
      p.local.n === this.n &&
      n === this.n &&
      profileId() === this.owner &&
      (p.mode === "match" || p.mode === "replay")
    );
  }
  async lookForKept(need: Need, m: Record<string, any>, tries = 0) {
    if (!this.current(m.n) || !this.pitch.apiUrl) return;
    const r = await fetchReplay({
      ...this.pitch.apiOpts(),
      code: this.pitch.code,
      check: (r) => this.pitch.keptCheck(r),
    });
    const still =
      this.current(m.n) &&
      this.pitch.mode === "match" &&
      this.pitch.local.n === m.n &&
      this.pitch.game.need?.kind === "over";
    if (!still) return;
    if (!r || r.n !== m.n || (m.hash && r.hash !== m.hash)) {
      // the api may not have made it whole yet (the last pushes are on their way)
      if (tries < 3)
        setTimeout(
          () => this.lookForKept(need, m, tries + 1),
          1500 * (tries + 1),
        );
      return;
    }
    this.pitch.note("kept", m.n);
    this.pitch.winnerCard(need, m, r, this.pitch.arrivedOver === m.n);
  }

  // At a match's end the end card shows at once (the MatchEnd board) and the badge
  // levels this match made new fill its row when the facts are in
  // (src/game/badge-flow.ts badgesOnCard); a guest sees the wood strip that signs in and
  // keeps the match. Only for a player of a match this browser saw whole, on an engine
  // with badges (2.1: never on a 1.13 match), never a Kid match, never an observer; once
  // a match. The chips the match paid fill their row once the api has verified the
  // match (pitchChips; before web 3.2.22 a pitch's end card never showed them).
  badgeMoment(need: Need, m: any, data: any, winner: any) {
    winner();
    const b = this.pitch.badges;
    if (!b || !data || this.pitch.observe || this.pitch.refused) return;
    if (!engineHasBadges(this.pitch.matchMm) || this.pitch.kidHere()) return;
    if (!this.pitch.sideHere()) return;
    // the card made again (REPLAY, then BACK TO THE PITCH): what the first one had
    if (this.momentFor === m.n) return this.endExtrasAgain(m.n);
    this.momentFor = m.n;
    if (!this.pitch.endCard) return;
    // what the badges call puts on this match's card, kept for a card made again
    const extras: Record<string, any> = (this.endExtras = {
      n: m.n,
      guest: null,
      badges: null,
      chips: null,
    });
    const card = () =>
      this.current(m.n) &&
      this.endExtras === extras &&
      this.pitch.endCardN === m.n
        ? this.pitch.endCard
        : null;
    const strip = () => {
      if (extras.guest || !card()) return;
      extras.guest = async () => {
        if (!(await b.signIn())) return null;
        const r = await this.pitch.claimMatch(m.n);
        return r?.pending
          ? phrase("Kept. Your badges are counted in a moment.")
          : phrase("Kept. This game is yours.");
      };
      card().setGuest(extras.guest);
    };
    if (profileSignedIn() === false) strip();
    if (profileSignedIn() === true) this.pitchChips(m, extras, card);
    badgesOnCard(
      ({ open }: { open?: any }) => this.runMoment(m, data, b, open),
      (changes, list, me) => {
        if (!card()) return;
        if (me.guest) return strip();
        extras.badges = [
          changes,
          {
            open: (id: string) =>
              openBadges(this.pitch.ui, {
                list,
                mine: me.after ?? {},
                start: id,
              }),
          },
        ];
        card().setBadges(...extras.badges);
      },
    );
  }

  // The chips match m paid, on its end card once the api has verified it (the pitch's
  // keep push, then "Verified results": src/net/pitch-chips.ts). Signed in only; shown
  // as a device match's are, while socialOn("chips") or for a preview account.
  async pitchChips(
    m: { n: number },
    extras: Record<string, any>,
    card: (...args: any[]) => any,
  ) {
    const api = this.pitch.badges?.chips;
    if (!api) return;
    const paid = await pitchPayment({
      mine: () => api.mine(),
      status:
        this.made && this.owner && api.match
          ? () =>
              api.match({
                pitch: this.pitch.code,
                made: this.made,
                n: m.n,
                forAccount: this.owner,
              })
          : null,
      pitch: this.pitch.code,
      n: m.n,
      // (through REPLAY too: the card made again after it shows the row)
      still: () => this.current(m.n) && this.endExtras === extras,
    });
    if (!paid || !this.current(m.n) || this.endExtras !== extras) return;
    if (!chipsShown(paid.answer, socialOn("chips"))) return;
    extras.preview = paid.answer.preview === true;
    extras.chips = matchPayment(paid);
    if (extras.chips) card()?.setChips(extras.chips);
  }

  // Match n's end card made again: its badge row, or the guest's strip (not once
  // signed in), and its chips row, as the end's calls left them on the first.
  endExtrasAgain(n: number) {
    if (!this.current(n)) return;
    const x = this.endExtras;
    const card = this.pitch.endCardN === n ? this.pitch.endCard : null;
    if (!x || x.n !== n || !card) return;
    if (x.badges) card.setBadges(...x.badges);
    else if (x.guest && profileSignedIn() !== true) card.setGuest(x.guest);
    if (x.chips && chipsShown(x, socialOn("chips"))) card.setChips(x.chips);
  }

  async runMoment(
    m: Record<string, any>,
    data: any,
    b: Record<string, any>,
    openMoment: any,
  ) {
    // guest or not from the account, never from a failed badges call (momentSelf)
    const start = this.pitch.badgeStart;
    if (start?.n === m.n && start.owner !== profileId()) return null;
    const self = await (start?.n === m.n
      ? start.self
      : momentSelf(b.api, profileSignedIn()));
    if (start?.n === m.n && start.owner !== profileId()) return null;
    if (!self || !this.current(m.n)) return null;
    const mine = self.mine;
    const members = this.room?.members ?? [];
    const players: any[] = [];
    for (const side of sidesIn(m.players))
      (m.players?.[side] ?? []).forEach((p: Record<string, any>, i: number) => {
        if (!p || p.cpu) return;
        const me = p.id === this.pitch.you;
        const card =
          members.find((x: Record<string, any>) => x.id === p.id)?.card ?? null;
        players.push({
          side,
          seat: i + 1,
          name: card?.name ?? p.name,
          king: card?.king ?? null,
          me,
          guest: me ? self.guest : !card,
          known: me && mine ? knownFrom(mine) : knownFrom(card?.badges),
        });
      });
    const meSeat = players.find((p) => p.me);
    // signed in, but the pitch has no card of ours (a revision 2 join): the match is kept
    // for the account by the seat's proof, quietly (backend/api/API.md "Claiming a match")
    if (
      mine &&
      meSeat &&
      !members.find((x: Record<string, any>) => x.id === this.pitch.you)?.card
    )
      this.pitch.claimMatch(m.n).catch(() => {});
    const moment = await runBadgeMoment({
      root: this.pitch.ui,
      call: b.call,
      inputs: {
        ...(data.start ? { start: data.start } : { setup: data.setup }),
        h0: data.h0 ?? undefined,
        log: data.log.map((x: Record<string, any>) => ({
          a: x.a,
          h: x.h ?? undefined,
        })),
        players: data.players ?? undefined,
        // the best of this match is a game of (a 2.0 host's; no badge reads it since 2.1.2)
        series:
          momentSeries(this.room?.doc?.series, m.n, this.pitch.winSide()) ??
          undefined,
      },
      where: "pitch",
      players,
      // still this match's end once the facts are in (not the lobby, not the next match)
      open: (root, o) =>
        this.current(m.n) && this.pitch.mode === "match"
          ? openMoment(root, o)
          : null,
      keep: async () => {
        if (!(await b.signIn())) return null;
        const r = await this.pitch.claimMatch(m.n);
        return r?.pending
          ? phrase("Kept. Your badges are counted in a moment.")
          : phrase("Kept. These are yours.");
      },
    });
    if (!this.current(m.n)) {
      moment?.close?.(true);
      return null;
    }
    this.pitch.moment = moment;
    return moment;
  }
}
