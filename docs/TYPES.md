# TypeScript

`src/` and `backend/` are TypeScript since December 2026. `npm run types` runs the check
(`tsc -p .`, about two seconds, then the stricter folders); `npm run check` and CI's
static part run it too.

## What is and is not TypeScript

- TypeScript: `src/`, `backend/api/`, `backend/pages/`, `backend/reels/`,
  `backend/pitch-server/`, and `types/`.
- JavaScript, not checked:
  - `backend/pitch-server/driver/` and its `test/`.
  - `src/sw/service-worker.js`, which the build ships as text.
  - `tests/`, `tools/`, `infra/` and what is vendored.

## How it works

- Nothing is compiled ahead of time. esbuild strips the types when it bundles. Node strips
  them when a test or a tool imports a `.ts` file. `tools/jsx.mjs` loads `.tsx`.
- Imports name the real file: `import { h } from "../ui/dom.ts"`.
- Only types that can be stripped: no `enum`, no `namespace`, no parameter properties
  (`erasableSyntaxOnly`). A type is imported with `import type` (`verbatimModuleSyntax`).
- A class field that is only a type is written `declare name: T`. Without `declare` it is
  a real field, set to `undefined` after the parent's constructor has run.
- `types/build.d.ts` holds what the build defines, `types/browser.d.ts` what a browser or a
  script adds to `window`, `types/library.d.ts` the looser `Object.values` and
  `Object.entries` used while so much is `any`.

## How strict it is

The conversion was scripted, so it is loose: parameters without a type are `any`
(`strict` is off). It catches a wrong name,
a missing or extra argument, an option nothing takes, a dead import and a dead branch, and in
`.tsx` an attribute of the wrong type: Preact sets `draggable="false"` as a property, where
the text "false" means true, so it is `draggable={false}`. It
does not catch a wrong value passed to a parameter that has no type.

The folders listed in `tools/types.mjs` (`backend/api`, `backend/pitch-server`, `src/game`, `src/modes`, `src/net`, `src/render` and
`src/ui` so far)
are held to more: everything there has a type, written or worked out (`noImplicitAny`). To tighten the rest, type the
parameters of the modules you change (about 800 have none) and add the folder to that list
once it has none left.

## The api's own shapes

`backend/api/types.ts` names what the api's files hand each other. `Rows` lists the accounts
table's rows by sort key, so `store.get(pk, "card")` answers a `CardRow | null` and
`store.query(pk, "log#")` a list of `LogRow`; a key made up at run time answers `Row`, whose
fields may be anything. A new kind of row gets its type there. The rows were described from
what the tests keep: a field an old row may lack is optional. `Message` is what a client sent
and nobody has checked yet, so its fields are `any` on purpose: check each before using it.

## The pitch server's own shapes

`backend/pitch-server/types.ts` does the same for the pitch server: `PitchState` is a pitch
as the core holds it, `Context` what one event gathers, and `Effect` and `PitchEvent` are
unions, so an effect or an event with a wrong or missing field fails the compiler. What a
client sent (`Message`), the lobby document (`Doc`) and what an older server stored
(`Stored`) are open on purpose: check each field before using it.

## The game's own shapes

`src/game/types.ts` names what the match screen's parts hand each other (the screen's
`Layout`, a throw's `Plan`, the `Stroke` under way) and `src/net/types.ts` what the players
of a pitch share (the lobby `Doc`, a `Member`, a `Lineup`, a message's `Frame`).
`src/render/types.ts` names what the drawing code hands itself (the canvas `Ctx`, the
screen's `Edges`, the `Scene`) and `src/modes/types.ts` the `ModeContext` a mode talks to. The
canvas a scene is drawn on is a `CanvasView`; the engine's own `View` is what it answers
about the match. Many inputs there are still `Record<string, any>` or `any`: that says the
shape has not been described yet, not that anything goes. Name it when you change the code.

## Missing values

`strictNullChecks` is on for everything the check covers: a value that may be `null` or
`undefined` must be checked before it is used. An array or a variable that starts empty
says what it will hold (`const out: any[] = []`), and a helper that always throws is typed
`never`. Write `!` only where a check elsewhere has already
ruled the missing value out.

`noImplicitReturns` was tried on everything (18 findings, no bug) and left off.

## Answers

What the api and the engine send is typed, so a misspelt or invented field fails the
compiler where it is read:

- `src/net/api-answers.ts`: the api's answers by route. A client names the route at the
  call: `call<"GET /account">("account")`.
- `src/engine/answers.ts`: the engine's answers by call. `engine.call("view")` and the
  engine's own methods have them already; a call the file does not name answers `any`.

They are written by hand and held to real answers: `tests/contract/api-answers.test.mjs`
compiles every exchange in `contract/api-exchanges.json` against its route's type, and
`tests/engine/answers.test.mjs` plays every engine the site carries and compiles what it
answers. A field that is missing, new or of another kind fails there. A new route needs
its type in the same pull request.

A type says what is sent, not that it arrived whole: an answer can be damaged, or come from
a server a version ahead. Keep the checks on what comes over the network.

## A check that reads the sources

Several tests and tools find source files by name (`tools/engine-calls.mjs`,
`tests/game/game-words.test.mjs`). They must look for `.ts` and `.tsx`: one that looks for
`.js` finds nothing and may pass.
