// This player's actions the pitch has not answered, kept on the device for each pitch
// (docs/MULTIPLAYER.md "An action made while the line is down"): a throw is written here
// as it is committed, before it is sent, and off again once the pitch answers. A page
// closed or loaded again in between has it on its return (PitchClient.takeUnsent), and
// gives it to the pitch only where the match stands as it stood when it was made.
const KEY = "kubb.unsent.";
// a mode's match is kept a week, and a pitch nobody is on is wiped after 30 days
const KEEP_MS = 30 * 24 * 3600 * 1000;

export function unsentStore(
  code: string,
  {
    storage = null,
    now = () => Date.now(),
  }: { storage?: any; now?: (...args: any[]) => any } = {},
) {
  const slot = KEY + code;
  const store = () => storage ?? globalThis.localStorage;
  let empty = false; // nothing is there, as this page left it
  return {
    // { member, n, list } as put, or null
    read() {
      try {
        const v = JSON.parse(store().getItem(slot) ?? "null");
        return v && Array.isArray(v.list) && now() - v.at < KEEP_MS ? v : null;
      } catch {
        return null;
      }
    },
    put(member: string, n: number | null, list: Record<string, any>[]) {
      try {
        if (list.length)
          store().setItem(slot, JSON.stringify({ member, n, list, at: now() }));
        else if (!empty) store().removeItem(slot);
        empty = !list.length;
      } catch {
        // no storage, or no room: they live as long as the page
      }
    },
    prune() {
      try {
        const s = store();
        for (let i = s.length - 1; i >= 0; i--) {
          const k = s.key(i);
          if (!k?.startsWith(KEY)) continue;
          let at = 0;
          try {
            at = JSON.parse(s.getItem(k))?.at ?? 0;
          } catch {
            // unreadable: of no use
          }
          if (now() - at >= KEEP_MS) s.removeItem(k);
        }
      } catch {
        // no storage
      }
    },
  };
}
