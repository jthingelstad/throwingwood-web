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
(`strict` is off) and what the engine and the api answer is `any`. It catches a wrong name,
a missing or extra argument, an option nothing takes, a dead import and a dead branch, and in
`.tsx` an attribute of the wrong type: Preact sets `draggable="false"` as a property, where
the text "false" means true, so it is `draggable={false}`. It
does not catch a value that may be `null`, or a wrong field on an engine's answer.

To tighten it, in the order that finds the most:

1. Describe the engine's answers (the view, the need, the snapshot) and the api's.
2. Type the parameters of the modules you change.
3. `strictNullChecks`: about 2,500 findings at the conversion. Helpers that always throw
   (`fail`, `bad`) must be typed `never` first, or their callers all report.

## Stricter folders

`tsconfig.strict.json` lists the folders that also pass `strictNullChecks`, where a value
that may be `null` or `undefined` must be checked before it is used. All of `backend/` is
there, and so is `src/net/`, each with the files it imports. Add a folder once it passes, and never take one out. In such a folder an array or a
variable that starts empty says what it will hold (`const out: any[] = []`).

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
