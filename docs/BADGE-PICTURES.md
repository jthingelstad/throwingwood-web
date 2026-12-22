# Badge pictures

Every badge's coin is drawn from the engine's pieces (`npm run art` for Kubb's,
`npm run art:modes` for the game modes'). A picture made by hand takes a drawn one's place
with no change to code:

1. Put it in `tools/art/pictures/` as `<badge>.png`, for every level of the badge, or
   `<badge>-<level>.png` for one level (`beginner`, `club`, `pro`, or `one`). The ids are in
   `/badges.json` and `src/badges/mode-badges.json`.
2. Run `npm run art` for one of Kubb's badges or `npm run art:modes` for a mode's. It cuts
   the circle, draws the level's ring (and a mode's rim) over it, and writes the four sizes
   the clients read under the same names as before.
3. Commit the picture and what was written, in a pull request with a version bump when a
   player sees it.

A file is a PNG, 1024 x 1024 px, at most 2 MB, filled to its edges, with no ring of its
own: the outer tenth of the radius (a fifth on a mode's coin) is under the ring. `npm run
check` refuses any other, a name that is no badge's, and coins not drawn again after a
picture changed. Take the file away and draw again to go back.

## Where a changed picture shows

- **The web**: with the deploy. A browser may keep the old one for a day
  (`max-age=86400`, tools/delivery-plan.mjs).
- **The apps, a badge they carry art for** (Kubb's, on iPhone, Apple TV, Android and
  desktop): the art in the app is drawn first, so a changed picture waits for the app's next
  release, which copies this folder's coins in.
- **The apps, a badge newer than the app**: fetched from the site by its `icon` path, and
  kept as any image is.
- **The modes' badges** are only on the web so far, so nothing waits for a release.

## Ink portraits

The editable SVGs in `art/badges/ink/` have square backgrounds with room for the level rings and mode rims. Run `node tools/render-ink-portraits.mjs` to write the corresponding full-size pictures, then `npm run art` and `npm run art:modes` for the client sizes. Use `node tools/render-ink-portraits.mjs --check` to compare the pictures with the SVGs. A level-specific picture still takes precedence.
