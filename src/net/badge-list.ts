// The badge list the site serves (docs/VERSIONS.md "/badges.json"): /badges.json, the newest engine's
// badges.list with the server's own badges laid over it (src/badges/badges-over.json),
// so a badge added there shows here with no new build. Refreshed after five minutes; anything
// that fails (offline, an old cache, a file that is not a list) leaves the engine's own
// list, put in the same shape (servedList).
//
//   loadBadgeList({ fetch })   refresh /badges.json; resolves to the list or null
//   badgeList(engineList)      the served list once loaded, else the engine's list in
//                              its shape (null with neither)
//   readBadgeList(text)        a served list checked and kept to what is drawn, or null
//
// A badge of a kind this build does not know still shows: its name, words, levels and
// icon are all in the list. Its icon comes from the list's own template
// (src/ui/art.ts registerBadgeIcons).
import {
  BADGE_ID,
  BADGES_MAX,
  LEVEL_ORDER,
  LIST_VERSION,
  servedList,
} from "../badges/served.ts";
import { registerBadgeIcons } from "../ui/art.ts";

export const BADGES_PATH = "/badges.json";
const TEXT_MAX = 64 * 1024;

let served: any = null;
let loading: any = null;
let refreshAt = 0;

const str = (v: any, max: number) =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : null;
const ICON = /^\/art\/badges\/[A-Za-z]{1,24}-\{level\}-\{size\}\.png$/;

export function readBadgeList(text: string) {
  let x;
  try {
    x = typeof text === "string" ? JSON.parse(text) : text;
  } catch {
    return null;
  }
  if (!x || typeof x !== "object" || x.v !== LIST_VERSION) return null;
  if (!Array.isArray(x.badges) || x.badges.length > BADGES_MAX) return null;
  const badges: any[] = [];
  for (const b of x.badges) {
    if (!BADGE_ID.test(b?.id ?? "")) continue;
    const name = str(b.name, 32);
    if (!name || badges.some((d) => d.id === b.id)) continue;
    const levels: Record<string, any> = {};
    for (const l of LEVEL_ORDER)
      if (Number.isSafeInteger(b.levels?.[l]) && b.levels[l] >= 0)
        levels[l] = b.levels[l];
    if (!Object.keys(levels).length) continue;
    badges.push({
      id: b.id,
      kind: str(b.kind, 24) ?? "play",
      family: str(b.family, 24) ?? "special",
      name,
      words: str(b.words, 140) ?? "",
      levels,
      icon: ICON.test(b.icon ?? "") ? b.icon : null,
    });
  }
  if (!badges.length) return null;
  const families = Array.isArray(x.families)
    ? x.families.filter((f: any) => str(f, 24))
    : [];
  for (const b of badges)
    if (!families.includes(b.family)) families.push(b.family);
  const names = (o: Record<string, any>) =>
    Object.fromEntries(
      Object.entries(o && typeof o === "object" ? o : {}).filter(
        ([k, v]) => str(k, 24) && str(v, 32),
      ),
    );
  return {
    v: LIST_VERSION,
    badges,
    families,
    familyNames: names(x.familyNames),
    levels: LEVEL_ORDER,
    levelNames: names(x.levelNames),
    adornments: Array.isArray(x.adornments) ? x.adornments : [10, 30, 60],
    icons: {
      sizes:
        Array.isArray(x.icons?.sizes) &&
        x.icons.sizes.every((s: any) => Number.isSafeInteger(s) && s > 0)
          ? x.icons.sizes
          : [64, 128, 256, 512],
    },
  };
}

export function loadBadgeList({
  fetch = (...a: Parameters<typeof globalThis.fetch>) => globalThis.fetch(...a),
  url = BADGES_PATH,
}: { fetch?: (...args: any[]) => any; url?: string } = {}) {
  if (served && Date.now() < refreshAt) return Promise.resolve(served);
  loading ??= (async () => {
    try {
      const res = await fetch(url, { credentials: "omit" });
      if (!res.ok) return null;
      const text = await res.text();
      if (text.length > TEXT_MAX) return null;
      const list = readBadgeList(text);
      if (list) {
        useBadgeList(list);
        refreshAt = Date.now() + 300000;
      }
      return list;
    } catch {
      return null;
    }
  })()
    .then((list) => list ?? served)
    .finally(() => {
      loading = null;
    });
  return loading;
}

// The list to draw from (tests set one with useBadgeList).
export function useBadgeList(list: any) {
  served = list;
  if (list) registerBadgeIcons(list);
}

export function badgeList(engineList: any = null) {
  if (served) return served;
  return engineList?.badges ? servedList(engineList) : null;
}

// for tests: forget the loaded list
export function resetBadgeList() {
  served = null;
  refreshAt = 0;
  loading = null;
}
