// A lock on a match against the computer while a tab plays it (the Web Locks API, one
// origin's tabs): another tab never offers it for RESUME, nor sends its record, while it
// is live here. A tab that closes lets its locks go. Without the API (an old browser)
// nothing is held and nothing is ever found held: one tab works as before.
const NAME = (id: string) => `kubb:solo:${id}`;

// Resolve only after the browser grants or refuses this tab ownership. A granted
// lock lasts until release() or tab close. Browsers without Web Locks retain local play.
// The browser lets go a moment after release(): await it before asking for the lock again.
export function holdMatch(
  id: string | null,
  locks: any = globalThis.navigator?.locks,
) {
  if (!id || !locks?.request) return Promise.resolve(() => {});
  return new Promise<any>((acquired) => {
    const held = locks
      .request(
        NAME(id),
        { mode: "exclusive", ifAvailable: true },
        (lock: any) => {
          if (!lock) {
            acquired(null);
            return;
          }
          return new Promise<void>((release) =>
            acquired(() => {
              release();
              return held;
            }),
          );
        },
      )
      .catch(() => acquired(null));
  });
}

// Is `id` held by a tab (this one or another)?
export async function matchHeld(
  id: string,
  locks: any = globalThis.navigator?.locks,
) {
  if (!id || !locks?.query) return false;
  try {
    const { held = [] } = await locks.query();
    return held.some((l: { name: string }) => l.name === NAME(id));
  } catch {
    return false;
  }
}

// Different games use different locks, but share one save slot per mode.
// Take the slot as well, and recheck what the player was offered after an
// async setup, resume dialog or network lookup. A later visit to the same
// match might have advanced it and closed by now.
export async function takeSlot(
  name: string,
  offered: Record<string, any> | null,
  read: (...args: any[]) => any,
  locks: any = globalThis.navigator?.locks,
) {
  const release = await holdMatch("slot:" + name, locks);
  if (!release) return null;
  const current = read();
  if (
    current?.id !== offered?.id ||
    current?.snap !== offered?.snap ||
    current?.actions?.length !== offered?.actions?.length ||
    current?.hashes?.at(-1) !== offered?.hashes?.at(-1)
  ) {
    release();
    return null;
  }
  return release;
}
