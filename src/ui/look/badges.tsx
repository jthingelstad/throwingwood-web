// The Badges tab (the canvas's GBadges board, WBadges wide; web 3.1.3): "Badges" and
// "9 of 24" on the sky, the Next card (the badge nearest its next level: its coin, its
// name and level, the bar and the way), then every badge in a grid, three a row on a
// phone and six wide: the ones had first, newest first, then the rest, nearest their
// next level first. A badge not had yet is faded. A tap opens the badge in a card: each
// level, got on its day or the way to it (badges-board.ts detail).
//
// The board's rules and words are src/ui/badges-board.ts's (badgesModel, progress,
// nextUp, newestBadges, coin, detail); this only lays them out. Another player's
// badges still open in openBadges (their profile, the badge moment).
//
// An account that has a game mode has the modes' badges under Kubb's, a grid a mode and one
// across them (`setModes`, the api's answer). The title's count and the Next card stay
// Kubb's: those badges are apart from its own (backend/api/API.md "Mode badges"). Opened with
// a mode picked on the home (`first`, its id), that mode's groups come first and Kubb's
// badges after them under a heading of their own.
//
//   openBadgesTab(host, { list, mine, first, onClose })
//     -> { el, close(why), update(mine), setModes(answer) }
import { phrase, sentence, wordTable } from "../../game/translate.ts";
import { useState } from "preact/hooks";
import {
  BADGE_TEXT,
  badgeDetail,
  badgesModel,
  coin,
  levelWord,
  modeBadgeGroups,
  newestBadges,
  nextUp,
  progress,
} from "../badges-board.ts";
import { registerBadgeIcons } from "../art.ts";
import { Card } from "./parts.tsx";
import { Art, Bar, TabPage, mountScreen } from "./page.tsx";

export const BADGES_TAB_TEXT = wordTable({
  title: BADGE_TEXT.title,
  count: (n: any, of: any) => sentence`${n} of ${of}`,
  next: (name: any, level: any) =>
    level ? sentence`Next: ${name} · ${level}` : sentence`Next: ${name}`,
  notYet: BADGE_TEXT.notYet,
  allThree: BADGE_TEXT.allThree,
  kubb: "Kubb",
  none: BADGE_TEXT.none,
});
const T = BADGES_TAB_TEXT;

// The grid's order: had (newest first), then nearest their next level, then the rest
// in the list's order
export function badgesOrder(model: Record<string, any>) {
  const had = newestBadges(model, model.badges.length);
  const seen = new Set(had.map((b: Record<string, any>) => b.id));
  const rest = nextUp(model).filter(
    (b: Record<string, any>) => !seen.has(b.id),
  );
  for (const b of rest) seen.add(b.id);
  return [
    ...had,
    ...rest,
    ...model.badges.filter((b: Record<string, any>) => !seen.has(b.id)),
  ];
}

// What a badge's tile says under its name: its level when had (and the way to the next
// while there is one, "Club · 25 of 75"), the way while it has begun, else "Not yet"
export function tileLine(b: Record<string, any>) {
  if (b.best) {
    if (b.count === null) return T.notYet;
    const best = BADGE_TEXT.best(b.count);
    return b.level > 0 ? `${levelWord(b.level, b.steps)} · ${best}` : best;
  }
  const p = progress(b);
  const at = p.next ? b.levels?.[p.next] : null;
  const way =
    b.steps.length > 1 && Number.isFinite(at) && b.count > 0
      ? sentence`${b.count} of ${at}`
      : null;
  if (b.level > 0) {
    const word = levelWord(b.level, b.steps);
    return b.steps.length === 1 || !way ? word : `${word} · ${way}`;
  }
  return way ?? T.notYet;
}

function NextCard({ b }: { b?: any }) {
  const p = progress(b);
  const level = p.next ? levelWord(b.steps.indexOf(p.next) + 1, b.steps) : null;
  return (
    <div class="lk-next" data-test="badges-next" data-badge={b.id}>
      <Art
        cls="lk-coin lk-next-coin"
        make={() => coin(b.id, b.level, 64, b.steps)}
        keys={[b.id, b.level]}
      />
      <span class="lk-next-words">
        <b class="lk-next-name">{T.next(b.name, level)}</b>
        {b.steps.length > 1 ? <Bar pct={p.pct} /> : null}
        <span class="lk-next-way">{p.toNext ?? b.words ?? ""}</span>
      </span>
    </div>
  );
}

// A grid of badges, in the order given
function Grid({ badges, open }: { badges?: any; open?: any }) {
  return (
    <ul class="lk-badge-grid" data-test="badges-list">
      {badges.map((b: Record<string, any>) => (
        <li
          key={b.id}
          class={`lk-badge${b.level > 0 ? "" : " lk-badge-not-yet"}`}
          data-test="badges-item"
          data-badge={b.id}
        >
          <button
            type="button"
            class="lk-badge-btn"
            aria-label={`${b.name}, ${levelWord(b.level, b.steps)}`}
            onClick={() => open(b.id)}
          >
            <Art
              cls="lk-coin"
              make={() => coin(b.id, b.level, 84, b.steps)}
              keys={[b.id, b.level]}
            />
            <b class="lk-badge-name">{b.name}</b>
            <span class="lk-badge-line">{tileLine(b)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ModeGroup({ group, open }: { group?: any; open?: any }) {
  const had = group.badges.filter(
    (b: Record<string, any>) => b.level > 0,
  ).length;
  return (
    <section
      class="lk-badge-group"
      data-test="badges-group"
      data-group={group.id}
    >
      <div class="lk-sec-head">
        <h2 class="lk-h2">{phrase(group.name)}</h2>
        <span class="lk-muted">{T.count(had, group.badges.length)}</span>
      </div>
      <Grid badges={group.badges} open={open} />
    </section>
  );
}

export function Badges({
  list,
  mine,
  modes = null,
  start = null,
  first = null,
}: {
  list?: any;
  mine?: any;
  modes?: any;
  start?: any;
  first?: any;
}) {
  const model = badgesModel(list, mine);
  const had = model.badges.filter((b) => b.level > 0).length;
  const next = nextUp(model)[0] ?? null;
  const [open, setOpen] = useState(start);
  const groups = modeBadgeGroups(modes);
  const picked = first
    ? groups.filter((g: Record<string, any>) => g.variant === first)
    : [];
  const rest = groups.filter((g: Record<string, any>) => !picked.includes(g));
  const count = T.count(had, model.badges.length);
  const shown = open
    ? [model, ...groups].flatMap((g) => g.badges).find((b) => b.id === open)
    : null;
  return (
    <TabPage
      title={T.title}
      test="badges-sheet"
      cls="lk-badges"
      action={
        // (Kubb's count, so it goes with Kubb's badges)
        picked.length ? null : (
          <span class="lk-pop lk-badges-count" data-test="badges-summary">
            {count}
          </span>
        )
      }
      over={
        shown ? (
          <Card
            label={phrase(shown.name)}
            onClose={() => setOpen(null)}
            test="badge-card"
          >
            <Art make={() => badgeDetail(shown)} keys={[shown.id]} />
          </Card>
        ) : null
      }
    >
      {picked.map((g: any) => (
        <ModeGroup key={g.id} group={g} open={setOpen} />
      ))}
      {picked.length ? (
        <div class="lk-sec-head lk-badge-kubb" data-test="badges-kubb">
          <h2 class="lk-h2">{T.kubb}</h2>
          <span class="lk-muted" data-test="badges-summary">
            {count}
          </span>
        </div>
      ) : null}
      {next ? <NextCard b={next} /> : null}
      {had ? null : <p class="lk-muted">{T.none}</p>}
      <Grid badges={badgesOrder(model)} open={setOpen} />
      {rest.map((g: any) => (
        <ModeGroup key={g.id} group={g} open={setOpen} />
      ))}
    </TabPage>
  );
}

export function openBadgesTab(
  host: any,
  {
    list,
    mine,
    start = null,
    first = null,
    modes = null,
    onClose = null,
  }: {
    list?: any;
    mine?: any;
    start?: any;
    first?: any;
    modes?: any;
    onClose?: any;
  },
) {
  let closed = false;
  if (modes) registerBadgeIcons(modes);
  const props = { list, mine, start, first, modes };
  const screen = mountScreen(host, <Badges {...props} />);
  const redraw = (more: Record<string, any>) => {
    if (!closed) screen.render(<Badges {...Object.assign(props, more)} />);
  };
  return {
    el: screen.el,
    // a newer answer from the api (src/net/read-cache.ts)
    update(next: any) {
      if (next) redraw({ mine: next });
    },
    // the modes' badges, for an account that has them (src/net/finding.ts modeBadges)
    setModes(answer: Record<string, any>) {
      registerBadgeIcons(answer);
      redraw({ modes: answer });
    },
    close(why = "tab") {
      if (closed) return;
      closed = true;
      screen.close();
      onClose?.(why);
    },
  };
}
