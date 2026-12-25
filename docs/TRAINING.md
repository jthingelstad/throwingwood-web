# Training

Short drills on the practice pitch that end on one reason and whose it is. The page is
`/practice/?training=1`. Nothing links to it, and an engine without the `training` feature
opens ordinary practice there. It is English only until it opens to players.

The engine holds the drills, the marking, the measured evidence and the reasons (kubb-engine
4.1.2, its `docs/TRAINING.md`). The page grades nothing: it shows `need().training`.

## Playing it before the engine is tagged

The engine is never vendored from a branch (docs/ENGINES.md). A development build is served
beside the site instead:

```
(cd <kubb-engine checkout> && node tools/development.mjs)
KUBB_STAGE_4=true npm run build
node tools/engine-preview.mjs <kubb-engine checkout>/build/development --training
```

`npm run training` does the last two for a checkout at `../training-engine`. The preview is
on this computer only and Control-C ends it.

## The parts (`src/training/`)

- `run.js`: the picker, a call, a throw, the end, WATCH BOTH. It answers `game.onNeed` and
  sends the two `training` actions through `game.applyOwn`. The throw is practice's own.
- `camera.js`: the call's picture. The engine's aim camera follows the stance, which is what
  is being asked, so a call has a camera of its own fitted to the spots and the kubbs.
- `cards.jsx`, `words.js`: what is shown. The call and the throw are marked apart. A reason is
  our own sentence with a name and a link beside it, never in quotation marks.

The spots are buttons over the pitch, so touch, Tab and arrows, and a controller reach them
(`src/ui/game-focus.js`). A throw level changed during a drill starts the drill again.

## Tests

`tests/game/training.test.mjs` needs no page. `tests/game/training-client.test.mjs` plays all
of it in Chromium at three sizes and is skipped until `KUBB_DEVELOPMENT_ENGINE` names a
development build; once the vendored engine has training it should run on that.

## Before it opens to players

The tagged engine, the other three languages (`phrase`, `sentence`), a way in from Practice,
the notebook, and Jamie's word that the call and the throw are fun.
