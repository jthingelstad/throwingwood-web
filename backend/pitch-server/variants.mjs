// Game modes on the service (Throwing Wood 4.0 preview, MODES.md on the workstream's main;
// backend/api/API.md "Modes"). In code, on the wire and in storage a mode is a `variant`;
// Kubb is the absence of the key, so every Kubb record stays byte for byte what it was.
//
// The service never asks which mode a game is: it carries the id, keeps mode pitches and
// games apart from Kubb's, and lets in only accounts flagged for the mode. Removing a
// mode is its one line here.

export const VARIANTS = Object.freeze(["baseball", "power", "speed"]);

// the shape of a mode id anywhere it is read (a card's `m`, a pitch record): a card made
// for a mode this server does not list yet still reads, so the two deploys need no order
export const VARIANT_ID = /^[a-z]{1,16}$/;
export const isVariant = (v) => typeof v === "string" && VARIANTS.includes(v);

// A list of modes, checked: the known ids in it, each once, in VARIANTS' order, or null
// when none. `shape` keeps any id of the right shape instead (what a card carries).
export function variantsOf(list, { shape = false } = {}) {
  if (!Array.isArray(list) || list.length > 16) return null;
  const ok = shape
    ? (v) => typeof v === "string" && VARIANT_ID.test(v)
    : isVariant;
  const out = [];
  for (const v of list) if (ok(v) && !out.includes(v)) out.push(v);
  if (!shape) out.sort((a, b) => VARIANTS.indexOf(a) - VARIANTS.indexOf(b));
  return out.length ? out : null;
}
