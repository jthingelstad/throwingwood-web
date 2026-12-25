// Which item is which from one frame to the next (src/render/scenes.ts, the Speedway).

// Each item's key from frame to frame: its id, and for an id met again in the same list
// (a race's lane keeps every baton thrown, each "baton1", engine 4.0) the id with the
// time it is met, so one piece is never matched with another's pose. null: no id.
export function pieceKeys(items: Record<string, any>[]) {
  const seen = new Map<any, any>();
  return (items || []).map((it: Record<string, any>) => {
    if (it?.id == null) return null;
    const n = (seen.get(it.id) ?? 0) + 1;
    seen.set(it.id, n);
    return n === 1 ? it.id : `${it.id}#${n}`;
  });
}
