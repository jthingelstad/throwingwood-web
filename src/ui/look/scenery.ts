// The picture behind the home where there are game modes (docs/MODES.md "Home"):
// the picked mode's `home.scenery`, over the Park. How far it is dimmed, its colour, its
// size and its fade are the numbers on .lk-scenery (src/styles/game/modes.css).
//
//   const scenery = mountScenery(el)
//   scenery.show(at)       at { src, base }: the picture's address, and the colour it
//                          fades into on a tall screen; null for the Park alone
//   scenery.warm([src])    fetched ahead, once the picture shown is up
//
// A picture is laid over the one before it only once it is ready, and the one before goes
// when the fade is over, so nothing behind them ever shows between two. A mode picked
// during a fade waits for its end; of several, the last is shown. One that does not load
// leaves what was there.
export function mountScenery(
  el: any,
  { document = globalThis.document }: { document?: any } = {},
) {
  let want: any = null;
  let shown: any = null; // { at, layer }
  let failed: any; // the one that did not load
  let busy = false;
  let done = Promise.resolve(); // the last run

  async function lay(at: { base: string; src: string }) {
    const layer = document.createElement("div");
    layer.className = "lk-scenery-layer";
    layer.style.setProperty("--base", at.base);
    const picture = document.createElement("div");
    picture.className = "lk-scenery-picture";
    const img = document.createElement("img");
    img.alt = "";
    img.src = at.src;
    picture.append(img);
    layer.append(picture);
    await img.decode?.();
    return layer;
  }

  async function run() {
    busy = true;
    while (want !== (shown?.at ?? null) && want !== failed) {
      const at = want;
      if (!at) {
        shown.layer.remove();
        shown = null;
        continue;
      }
      let layer;
      try {
        layer = await lay(at);
      } catch {
        if (want === at) failed = at;
        continue;
      }
      // another was picked while this one loaded
      if (want !== at) continue;
      el.append(layer);
      // none with reduced motion: it is there at once
      const fades = layer.getAnimations?.() ?? [];
      await Promise.allSettled(
        fades.map((a: Record<string, any>) => a.finished),
      );
      shown?.layer.remove();
      shown = { at, layer };
    }
    busy = false;
  }

  const warmed = new Set<any>();
  return {
    show(at: { base: string; src: string } | null) {
      want = at ?? null;
      failed = undefined;
      if (!busy) done = run();
      return done;
    },
    async warm(srcs: string[]) {
      await done;
      for (const src of srcs) {
        if (warmed.has(src)) continue;
        warmed.add(src);
        document.createElement("img").src = src;
      }
    },
  };
}
