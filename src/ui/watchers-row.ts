// Who is watching, over the pitch in a match (web 3.2.x; Jamie, 2026-12-19: "make sure
// that the players can see that there is an observer watching and they should see the
// observers icon, and be able to tap that icon to see their player card"). A row of
// faces just under the header (the `.hud-rail`, at its left: the screen's right has the
// throw's steps, the meter and the turn's card), one for each watcher connected (an observer, the
// pitch's `role: "observer"`), the newest last: their avatar from their card (a guest's
// grey mark), a tap opening their player card. Past `max` the last place says how many
// more, and opens the first of them. Shown while a match is on the screen and nothing
// covers the pitch; the faces never take the throw's touches (#ui > * takes touches only
// on the row itself).
//
//   const row = new WatchersRow({ open(id) })
//   row.el                  the row, appended to the game's layer
//   row.set(list, shown)    list: [{ id, name, face, you }]; shown: may it show now;
//                           placed under the header, and what stands under it, as they
//                           are drawn now
import { sentence } from "../game/translate.ts";
import { h } from "./dom.ts";
import { faceImg } from "./art.ts";
import { LOBBY_TEXT as L } from "./lobby-words.ts";

export const WATCHERS_TEXT = {
  // (read when it is drawn: the language is known only after this file is loaded)
  get label() {
    return L.watching;
  },
  one: (name: any) => sentence`${name}, watching`,
  more: (n: any) => sentence`${n} more watching`,
};

const GAP = 8; // px between the row and what stands over it

export class WatchersRow {
  declare open: any;
  declare max: number;
  declare key: string | null;
  declare stepsRoom: number;
  declare faces: any;
  declare el: any;
  declare under: any;

  // under: the box the faces go beneath instead of the header, where there is one
  constructor({
    open,
    max = 4,
    under = null,
  }: {
    open?: any;
    max?: number;
    under?: any;
  }) {
    this.open = open;
    this.under = under;
    this.max = max;
    this.key = null;
    this.stepsRoom = 0; // px the throw's steps take under the header (place)
    this.faces = h("div.watchers-faces");
    this.el = h(
      "div.watchers-row",
      {
        hidden: true,
        role: "group",
        "aria-label": WATCHERS_TEXT.label,
        "data-test": "watchers-row",
      },
      h("span.watchers-label", { "aria-hidden": "true" }, WATCHERS_TEXT.label),
      this.faces,
    );
  }

  set(list: any[], shown = true) {
    const on = shown && list.length > 0;
    this.el.hidden = !on;
    if (!on) return;
    this.place();
    // drawn again only when who watches (or how they look) changes
    const key = JSON.stringify(
      list.map((w: Record<string, any>) => [
        w.id,
        w.name,
        w.face?.card?.king ?? null,
        !!w.you,
      ]),
    );
    if (key === this.key) return;
    this.key = key;
    const seen = list.slice(0, this.max);
    const rest = list.slice(this.max);
    const btn = (w: Record<string, any>) =>
      h(
        "button.watcher",
        {
          type: "button",
          "aria-label": WATCHERS_TEXT.one(w.name),
          title: w.name,
          "data-test": "watcher",
          "data-member": w.id,
          "data-you": w.you ? "1" : null,
          onclick: () => this.open(w.id),
        },
        faceImg(w.face ?? {}, 30),
      );
    this.faces.replaceChildren(
      ...seen.map(btn),
      ...(rest.length
        ? [
            h(
              "button.watcher.watcher-more",
              {
                type: "button",
                "aria-label": WATCHERS_TEXT.more(rest.length),
                "data-test": "watcher-more",
                onclick: () => this.open(rest[0].id),
              },
              `+${rest.length}`,
            ),
          ]
        : []),
    );
  }

  // Under the header, at its left, a little below its lowest part (its pills wrap to a
  // second row for a watcher, and a phone held upright has its own), and under whatever
  // else stands there on a narrow screen: the throw's steps, the watch view's button,
  // the advantage line, the pitch's line, a verdict, a turn's card, the throw's words.
  // With no header drawn, where the stylesheet puts it.
  place() {
    const root = this.el.parentNode;
    const box = this.under?.();
    if (box && root) {
      const w = this.el.getBoundingClientRect().width;
      const left = Math.min(box.x, root.clientWidth - w - 12);
      this.el.style.left = `${Math.round(left)}px`;
      this.el.style.top = `${Math.round(box.y + box.height + GAP)}px`;
      return;
    }
    const rail = root?.querySelector?.(".hud-rail");
    const r = rail?.getBoundingClientRect?.();
    const u = root?.getBoundingClientRect?.();
    if (!r || !u || !r.width || !r.height) {
      this.el.style.left = "";
      this.el.style.top = "";
      return;
    }
    const me = this.el.getBoundingClientRect();
    const beside = (b: Record<string, any>) =>
      b.left < r.left + me.width && b.right > r.left;
    let top = r.bottom + GAP;
    // the steps' room is kept while they hide (a throw in flight): the faces stand still
    const steps = root
      .querySelector(":scope > .look-steps")
      ?.getBoundingClientRect();
    if (steps?.height)
      this.stepsRoom = beside(steps) ? steps.bottom - r.bottom : 0;
    if (!root.querySelector(":scope > .tray:not([hidden])"))
      top += this.stepsRoom;
    const others = [
      ...root.querySelectorAll(":scope > :is(.tray, .adv, .net):not([hidden])"),
      // the verdict over a phone held upright, and the turn's card
      ...root.querySelectorAll(
        ":scope > .center > :is(.flag, .verdicts, .rest), .cue > .cue-card",
      ),
      // what the throw is told, and an open slider's line
      ...root.querySelectorAll(
        ":scope > :is(.hand-cue, .plan-caption):not([hidden])",
      ),
    ]
      .map((e) => e.getBoundingClientRect())
      .filter((b) => b.height && beside(b))
      .sort((x, y) => x.top - y.top);
    for (const b of others)
      if (b.top < top + me.height && b.bottom > top) top = b.bottom + GAP;
    this.el.style.left = `${Math.round(r.left - u.left)}px`;
    this.el.style.top = `${Math.round(top - u.top)}px`;
  }

  destroy() {
    this.el.remove();
  }
}
