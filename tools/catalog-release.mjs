// A catalog release uses the ordinary checked main delivery and API bundle. Its
// public write set deliberately excludes HTML, JavaScript and release markers.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { pitchEmotes } from "./pitch-emotes.mjs";
import { apiCatalog } from "./emotes-catalog.mjs";
import { isDeepStrictEqual } from "node:util";
import { iconFile, stepsOf } from "../src/badges/served.js";

export const lists = [
  "badges.json",
  "art/emotes/sound-index.json",
  "art/emotes/catalog.json",
];
// The Badges tab icon has a fixed checksum in the installed worker (pwa.mjs).
export const media = (key) =>
  key !== "art/badges/winner-club-128.png" &&
  /^art\/(badges\/[a-zA-Z]+-(one|beginner|club|pro)-(64|128|256|512)\.png|emotes\/(stills|animations|sounds)\/[a-z0-9-]+\.[0-9a-f]{12}\.(png|wav))$/.test(
    key,
  );
export function catalogInput(path) {
  return (
    [
      "src/badges/badges-over.json",
      "backend/api/emotes.json",
      "backend/pitch-server/emotes.json",
      "backend/pitch-server/cloudflare.config.ts",
      "backend/pitch-server/version-sources.json", // follows VERSION (tools/pitch-version.mjs)
      "src/ui/art-list.json",
      "tools/art/art.json",
      "docs/art/contact-sheet.png", // generated alongside the badge icons by npm run art
      "public/art/manifest.json",
    ].includes(path) ||
    path.startsWith("art/emotes/") ||
    (path.startsWith("public/") &&
      (media(path.slice(7)) || lists.includes(path.slice(7))))
  );
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const json = async (p) => JSON.parse(await fs.readFile(p, "utf8"));
export function compatible(previous, next) {
  const old = pitchEmotes(previous),
    incoming = pitchEmotes(next);
  if (!isDeepStrictEqual(old.free, incoming.free))
    throw Error("Keep the original free eight");
  for (const [id, n] of Object.entries(old.emotes))
    if (incoming.emotes[id] !== n)
      throw Error("Keep published emote " + id + " at " + n);
}

// Both addresses must recognize every new id before the API can sell one.
export async function checkPitch(bytes, get = fetch) {
  const expected = JSON.parse(bytes);
  for (const name of ["pitch", "throwingwood-pitches"]) {
    const res = await get(
      "https://" + name + ".throwingwood.workers.dev/health?emotes=1",
      { signal: AbortSignal.timeout(10000) },
    );
    const body = (await res.text()).trim();
    if (
      res.ok &&
      body.startsWith("{") &&
      isDeepStrictEqual(JSON.parse(body), expected)
    )
      continue;
    throw Error(
      name + ": publish the pitch server on Otto before releasing this catalog",
    );
  }
}
export async function validateCatalog(root, readLive) {
  const cat = await json(root + "/art/emotes/catalog.json"),
    sounds = await json(root + "/art/emotes/sound-index.json");
  const pitch = await fs.readFile("backend/pitch-server/emotes.json");
  if (
    cat.schemaVersion !== 1 ||
    sounds.schemaVersion !== 1 ||
    sounds.format !== "wav" ||
    !cat.catalogRevision ||
    sounds.catalogRevision !== cat.catalogRevision ||
    !isDeepStrictEqual(pitchEmotes(cat), JSON.parse(pitch)) ||
    !isDeepStrictEqual(apiCatalog(cat), await json("backend/api/emotes.json"))
  )
    throw Error("Regenerate both emote maps and sound index");
  for (const e of cat.emotes) {
    const sound = sounds.emotes[e.id];
    if (
      !sound ||
      sound.animationRevision !== e.revision ||
      !/^stills\/[a-z0-9-]+\.[a-f0-9]{12}\.png$/.test(e.still) ||
      !sha(await fs.readFile(root + "/art/emotes/" + e.still)).startsWith(
        e.still.split(".")[1],
      )
    )
      throw Error("Invalid still or sound for " + e.id);
  }
  const badges = await json(root + "/badges.json");
  for (const b of badges.badges)
    for (const level of stepsOf(b))
      for (const size of badges.icons.sizes)
        await fs.access(root + iconFile(b, level, size));
  if (readLive) {
    const old = await readLive();
    compatible(old, cat);
    if (
      !isDeepStrictEqual(old.emotes, cat.emotes) &&
      old.catalogRevision === cat.catalogRevision
    )
      throw Error("New emotes require a new catalog revision");
    if (!isDeepStrictEqual(pitchEmotes(old), pitchEmotes(cat)))
      await checkPitch(pitch);
  }
}
