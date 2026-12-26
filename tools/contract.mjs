// The words contract (contract/README.md): the web is the reference client, so the words the
// other clients mirror are written out here as data, from the web's own modules, for the
// Apple apps and Android to vendor at a commit and test their copies against. Nothing in the
// game reads contract/words.json; it exists so that a client's test fails when its words
// drift from the web's, instead of a person noticing on screen.
//
// A plain word is written as it is. A word made by a function is written as its `cases`:
// the function called with each of the sample arguments in SAMPLES below, and the text it
// gave. A new function word without samples fails the write, so the contract never skips one.
//
//   node tools/contract.mjs write    updates the words, exchanges, Baseball fixture and platform hashes
//   node tools/contract.mjs check    fails on stale generated output
import fs from "node:fs";
import { createHash } from "node:crypto";
import { controls, menuKeys, keyRows } from "../src/game/inputs.ts";
import { SOCIAL_NAMES, VERSIONS_SCHEMA } from "../src/site/versions.ts";
import { readSocial } from "../src/net/social.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { modesFor } from "../src/modes/index.ts";
import { HAND_EN } from "../src/game/hand.ts";
import { messages, message } from "../src/game/messages.ts";
import { phrases } from "../src/game/catalog.ts";
import { LOBBY_TEXT, SIDE_WORD } from "../src/ui/lobby-words.ts";
import { ACTIVE_TEXT } from "../src/ui/active-words.ts";
import { GAMES_TEXT } from "../src/ui/your-games.ts";
import { UPDATE_WORDS } from "../src/net/update-words.ts";
import { AWAY_WORDS, RESIGN_WORDS } from "../src/net/away-words.ts";
import { PIN_WORDS } from "../src/ui/pin.ts";
import { CHIPS_TEXT } from "../src/ui/chips.ts";
import { OUT_OF_STEP_WORDS } from "../src/ui/out-of-step.ts";
import { SCENE_TEXT } from "../src/ui/scene-tiles.ts";
import { ACTIONS, KID_ACTIONS, PLATFORMS, SCREENS } from "../src/net/counts.ts";
import { aimTune } from "../src/net/aim.ts";
import { pitchTune } from "../src/net/pitch-client.ts";
import { emoteTune } from "../src/net/emotes.ts";
import { ERROR_OSES } from "../src/net/errors.ts";
import { registerJsx } from "./jsx.mjs";
import { baseballHand } from "./baseball-hand.mjs";
import { recordExchanges } from "./api-exchanges.mjs";
import { creditBlocks } from "../src/site/markdown.ts";
import { LANGUAGES } from "../src/languages/index.ts";

// The cards' words come from modules that load .jsx parts: Node loads those once the
// hook is in (tools/jsx.mjs), so they are imported after it.
registerJsx();
const { PITCH_CARD_TEXT } = await import("../src/ui/pitch-card.ts");
const { YOU_TEXT } = await import("../src/ui/you.ts");
const { END_TEXT } = await import("../src/ui/end-card.ts");

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BASEBALL_HAND = path.join(
  here,
  "tests",
  "fixtures",
  "baseball-hand.json",
);
export const CONTRACT_FILE = path.join(here, "contract", "words.json");
// the api's exchanges (tools/api-exchanges.mjs, contract/README.md "Api exchanges")
export const EXCHANGES_FILE = path.join(here, "contract", "api-exchanges.json");
// About's credits for the apps, from content/credits/ (contract/README.md "About")
export const ABOUT_FILE = path.join(here, "contract", "about.json");
export const about = () =>
  JSON.stringify(
    {
      schema: 1,
      languages: Object.fromEntries(
        LANGUAGES.map((tag) => [tag, creditBlocks(tag)]),
      ),
    },
    null,
    2,
  ) + "\n";
export const exchanges = async () =>
  JSON.stringify(await recordExchanges(), null, 2) + "\n";

// The sample arguments for each function word, by its path. Placeholders such as "{host}"
// stand for a name a client passes through unchanged; numbers pick plural forms.
const SAMPLES = {
  "lobby.openSeats": [[1], [3]],
  "lobby.emptySide": [["{side}", "{bot}"]],
  "lobby.starts": [["{host}"]],
  "lobby.readyCount": [[1], [2]],
  "lobby.throwLine": [["standard"]],
  "lobby.more": [[3]],
  "lobby.moveTo": [["Us"], ["Them"]],
  "lobby.withSide": [["Us"], ["Them"]],
  "lobby.madeBy": [["{name}"]],
  "lobby.shareLine": [["#K7QM3RXT"], [null]],
  "lobby.optionsLine": [["{line}"]],
  "lobby.sidesChoice": [[1], [2], [3]],
  "lobby.setBy": [["{host}"]],
  "lobby.newerNote": [["{version}"]],
  "lobby.newerOff": [[["Kubb Stacking"]], [["Kubb Stacking", "Wind"]]],
  "lobby.teamName": [["{side}"]],
  "lobby.watchingTitle": [[3]],
  // Your games (src/ui/your-games.ts), phase 2: the log, a game you played or watched
  "games.withYou": [[1], [14]],
  "games.team": [["{side}"]],
  "games.sideWon": [["{side}"]],
  "games.madeBy": [["{name}"]],
  "games.guestCome": [[1], [2], [9]],
  "games.how.king": [[11]],
  "games.how.king toppled early": [[11]],
  "games.how.king toppled by a thrown kubb": [[11]],
  "games.how.resigned": [[11]],
  // the card over a match on an engine the client does not carry (docs/ENGINES.md)
  "update.olderMatch": [
    ["page", true],
    ["app", true],
    ["app", false],
  ],
  // From the engine (pitch.optionLabel), which every client already carries: not a web word.
  "lobby.line.wind": "engine",
  // the line under the status pill when the member whose turn it is has gone
  "away.away": [["{name}"]],
  "resigned.other": [["{name}"]],
  "away.you": [["throw"], ["raise"], ["punish"], ["other"]],
  "away.other": [
    ["{name}", "throw"],
    ["{name}", "raise"],
    ["{name}", "punish"],
  ],
  // the PIN (src/ui/pin.ts)
  "pin.line": [
    ["{scene}", "{host}"],
    ["{scene}", null],
  ],
  "pin.has": [["{host}"], [null]],
  "pin.wrong": [[]],
  "pin.wait": [[1], [5]],
  // chips (src/ui/chips.ts): counts as the web writes them, 1,250 with its comma
  "chips.balance": [[1], [1250]],
  "chips.fresh": [[5]],
  "chips.left": [[1], [3]],
  "chips.down": [[5], [3]],
  "chips.streak": [[3]],
  "chips.won": [["{who}"]],
  "chips.lost": [["{who}"]],
  "chips.badge": [["{name}", "{level}"]],
  "chips.bought": [["{name}"]],
  "chips.giftEmote": [["{name}"]],
  "chips.earned": [[25], [1250]],
  "chips.spent": [[25], [1250]],
  "chips.kubbs": [[3, 5]],
  // a pitch's card (src/ui/pitch-card.ts)
  "pitchCard.games": [[1], [4]],
  "pitchCard.lastOne": [["{when}"]],
  "pitchCard.youPlayed": [[4]],
  "pitchCard.on": [[0], [1], [3]],
  "pitchCard.madeIt": [["{when}"], [null]],
  "pitchCard.players": [[1], [6]],
  "pitchCard.seeAll": [[12]],
  "pitchCard.playedTitle": [["{name}"]],
  "pitchCard.playedFacts": [
    [1, 1],
    [6, 4],
  ],
  "pitchCard.showMore": [[5]],
  "pitchCard.scene": [["{name}"]],
  "pitchCard.pinDigits": [["{digits}"]],
  "pitchCard.stakesTitle": [["{name}"]],
  "pitchCard.stakesStays": [[0], [1], [4]],
  // the player's own page (src/ui/you.ts)
  "you.badgesOwn": [[3, 40]],
  "you.badgesTheirs": [[3]],
  "you.pitchCount": [[1], [4]],
  "you.seeAll": [[12]],
  "you.withYou": [[1], [4]],
  "you.games": [[1], [4]],
  "you.lastGame": [["{when}"]],
  "you.yourLead": [[1], [4]],
  "you.showMore": [[5]],
  "you.youPlayedCap": [[4]],
  "you.lastGameCap": [["{when}"]],
  "you.fadesIn": [[1], [3]],
  // the end card (src/ui/end-card.ts)
  "end.wins": [["{name}"]],
  "end.chips": [[25], [1250]],
  "end.balance": [[0], [1250]],
  "end.onTurn": [[7]],
  "end.left": [
    ["{who}", 1],
    ["{who}", 3],
  ],
  // the match out of step (src/ui/out-of-step.ts)
  "outOfStep.takeOff": [["{name}"]],
  // the scene picker (src/ui/scene-tiles.ts)
  "scene.changeScene": [["{name}"]],
  "scene.changed": [["{name}"]],
};

// The names the api takes (backend/api/API.md): a device's `platform` ("Devices"), and
// the fronts its product lines and error reports name (`front`; anything else is
// "other", none said "unknown"). tests/contract/words.test.mjs holds these to the api.
export const API_DEVICE_PLATFORMS = Object.freeze(["ios", "android", "web"]);
export const API_FRONTS = Object.freeze([
  "web",
  "ios",
  "ipados",
  "mac",
  "android",
  "tvos",
  "visionos",
  "steam",
]);

// The timings both native clients must share with the web (docs/MULTIPLAYER.md "Aim",
// PROTOCOL.md, docs/EMOTES.md): written as the web's own tunes, in milliseconds unless
// the name says otherwise.
export function numbers() {
  return {
    // the aim on the wire (src/net/aim.ts): samples a second at most, how far behind a
    // watcher draws, how long an action waits for its aim, a silent sender
    aim: {
      hz: aimTune.hz,
      delayMs: aimTune.delayMs,
      holdMaxMs: aimTune.holdMaxMs,
      staleMs: aimTune.staleMs,
    },
    // the socket (src/net/pitch-client.ts): keep-alive, reconnect and backoff, and the
    // pace of our own actions
    pitch: { ...pitchTune },
    // emotes (src/net/emotes.ts): how long one plays, the button's rest, the replay's
    // wait, how many a match keeps, the picker's page and favorites, Most used
    emotes: {
      playMs: emoteTune.playMs,
      cooldownMs: emoteTune.cooldownMs,
      replayCapMs: emoteTune.replayCapMs,
      kept: emoteTune.kept,
      quick: emoteTune.quick,
      favMax: emoteTune.favMax,
      top: emoteTune.top,
    },
  };
}

function walk(value, at, used) {
  if (typeof value === "function") {
    const samples = SAMPLES[at];
    if (!samples)
      throw new Error(
        `${at} is a function word with no samples in tools/contract.mjs`,
      );
    used.add(at);
    if (samples === "engine") return { engine: true };
    return { cases: samples.map((args) => ({ args, text: value(...args) })) };
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort())
      out[key] = walk(value[key], `${at}.${key}`, used);
    return out;
  }
  return value;
}

export function contract() {
  const used = new Set();
  const words = {
    schema: 1,
    note: "Generated by tools/contract.mjs from the web's modules; see contract/README.md. Do not edit.",
    timedHand: HAND_EN,
    messages,
    phrases,
    lobby: walk(LOBBY_TEXT, "lobby", used),
    sides: walk(SIDE_WORD, "sides", used),
    // one device in use (backend/api/API.md "The device in use")
    active: walk(ACTIVE_TEXT, "active", used),
    games: walk(GAMES_TEXT, "games", used),
    // what a pitch says about versions (src/net/update-words.ts): the words every client shares
    update: walk({ olderMatch: UPDATE_WORDS.olderMatchOn }, "update", used),
    // the word tables the Apple app cites most (2026-12-21)
    away: walk(AWAY_WORDS, "away", used),
    resigned: walk(RESIGN_WORDS, "resigned", used),
    pin: walk(PIN_WORDS, "pin", used),
    chips: walk(CHIPS_TEXT, "chips", used),
    pitchCard: walk(PITCH_CARD_TEXT, "pitchCard", used),
    you: walk(YOU_TEXT, "you", used),
    end: walk(END_TEXT, "end", used),
    outOfStep: walk(OUT_OF_STEP_WORDS, "outOfStep", used),
    scene: walk(SCENE_TEXT, "scene", used),
    // the analytics names (docs/ANALYTICS.md, src/net/counts.ts): only these are counted
    analytics: {
      screens: [...SCREENS],
      actions: [...ACTIONS],
      kidActions: [...KID_ACTIONS],
      platforms: [...PLATFORMS],
    },
    // the names the api takes
    api: {
      devicePlatforms: [...API_DEVICE_PLATFORMS],
      fronts: [...API_FRONTS],
      // an error report's `os` (API.md "Error reports"): any other is refused
      errorOses: [...ERROR_OSES],
    },
    numbers: numbers(),
  };
  const stale = Object.keys(SAMPLES).filter((k) => !used.has(k));
  if (stale.length)
    throw new Error(
      `samples for words that no longer exist: ${stale.join(", ")}`,
    );
  return JSON.stringify(words, null, 2) + "\n";
}

export const MANIFEST = path.join(here, "contract", "platforms.json");
export function manifest() {
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const hashes = (folder, names) =>
    Object.fromEntries(
      names
        .sort()
        .map((name) => [
          name,
          digest(fs.readFileSync(path.join(here, folder, name))),
        ]),
    );
  const fixtures = "backend/pitch-server/conformance";
  const social = Object.fromEntries(SOCIAL_NAMES.map((name) => [name, true]));
  const switches = [
    null,
    { schema: VERSIONS_SCHEMA, social },
    {
      schema: VERSIONS_SCHEMA,
      social: Object.fromEntries(SOCIAL_NAMES.map((name) => [name, "true"])),
    },
    { schema: -1, social },
    // Keep the file's native switches distinct from the browser's extra gate.
    {
      schema: VERSIONS_SCHEMA,
      social: {
        accounts: true,
        appleSignIn: true,
        appleLink: true,
        appleWeb: false,
        accountRecovery: false,
        steamPair: false,
      },
    },
    {
      schema: VERSIONS_SCHEMA,
      social: {
        accounts: true,
        appleSignIn: true,
        appleLink: false,
        appleWeb: true,
        accountRecovery: false,
        steamPair: false,
      },
    },
    {
      schema: VERSIONS_SCHEMA,
      social: {
        accounts: true,
        badges: true,
        chips: false,
        accountRecovery: true,
        steamPair: false,
      },
    },
  ];
  return (
    JSON.stringify(
      {
        schema: 1,
        words: digest(contract()),
        conformance: hashes(
          fixtures,
          fs
            .readdirSync(path.join(here, fixtures))
            .filter((n) => n.endsWith(".json")),
        ),
        references: hashes("", [
          "backend/api/API.md",
          "contract/about.json",
          "contract/api-exchanges.json",
          "backend/pitch-server/PROTOCOL.md",
          "tests/fixtures/social-contract.json",
          "tests/fixtures/pitch-transition.json",
          "tests/fixtures/baseball-hand.json",
          "tests/fixtures/solo-3.3-seed22.json",
          "tests/fixtures/replay-north-south.json",
        ]),
        input: { controls, menuKeys, keys: keyRows },
        // The current account gate on a build with all three modes.
        privateModes: [
          null,
          {},
          { modes: "baseball" },
          { modes: ["unknown", "speed", "baseball", "speed"] },
          { modes: ["power", "speed", "baseball"] },
        ].map((account) => ({ account, enabled: modesFor(account) })),
        messageCases: [
          ["timedHand.set", "de-AT", {}],
          ["timedHand.ready", "sv-SE", {}],
          ["timedHand.release", "es-MX", {}],
          ["baseball.runs", "es", { count: 1 }],
          ["baseball.runs", "es-ES", { count: 3 }],
          ["timedHand.release", "fi-FI", {}],
          ["baseball.runs", "en", { count: 0 }],
          ["baseball.runs", "en", { count: 1 }],
          ["baseball.runs", "de", { count: 5 }],
          ["baseball.final", "sv", { a: 0, b: 5 }],
          ["active.failed", "de", {}],
          ["language.automatic", "sv-FI", {}],
          ["language.account", "de-DE", {}],
          ["sharePitch.message", "sv", { name: "Kelp Cove" }],
          ["sharePitch.modeMessage", "de", { name: "Baseball Kubb" }],
        ].map(([id, locale, args]) => ({
          id,
          locale,
          args,
          text: message(id, args, locale),
        })),
        switches: switches.map((file) => ({ file, enabled: readSocial(file) })),
      },
      null,
      2,
    ) + "\n"
  );
}
const mode = process.argv[2];
if (import.meta.url === `file://${process.argv[1]}`) {
  const made = contract();
  const example = JSON.stringify(await baseballHand(), null, 2) + "\n";
  const recorded =
    mode === "write" || mode === "check" ? await exchanges() : "";
  if (mode === "write") {
    fs.mkdirSync(path.dirname(CONTRACT_FILE), { recursive: true });
    fs.writeFileSync(CONTRACT_FILE, made);
    // before the manifest, which hashes it
    fs.writeFileSync(EXCHANGES_FILE, recorded);
    fs.writeFileSync(ABOUT_FILE, about());
    fs.writeFileSync(BASEBALL_HAND, example);
    fs.writeFileSync(MANIFEST, manifest());
    console.log(`wrote ${path.relative(here, CONTRACT_FILE)}`);
    console.log(`wrote ${path.relative(here, EXCHANGES_FILE)}`);
    console.log(`wrote ${path.relative(here, ABOUT_FILE)}`);
    console.log(`wrote ${path.relative(here, BASEBALL_HAND)}`);
  } else if (mode === "check") {
    const kept = fs.existsSync(CONTRACT_FILE)
      ? fs.readFileSync(CONTRACT_FILE, "utf8")
      : "";
    const keptExchanges = fs.existsSync(EXCHANGES_FILE)
      ? fs.readFileSync(EXCHANGES_FILE, "utf8")
      : "";
    if (
      !fs.existsSync(BASEBALL_HAND) ||
      fs.readFileSync(BASEBALL_HAND, "utf8") !== example ||
      kept !== made ||
      keptExchanges !== recorded ||
      !fs.existsSync(ABOUT_FILE) ||
      fs.readFileSync(ABOUT_FILE, "utf8") !== about() ||
      !fs.existsSync(MANIFEST) ||
      fs.readFileSync(MANIFEST, "utf8") !== manifest()
    ) {
      console.error(
        "platform, Baseball, words, About or api exchanges contract is stale: run node tools/contract.mjs write",
      );
      process.exit(1);
    }
    console.log("contract/words.json matches the web's words");
    console.log("contract/api-exchanges.json matches the api's answers");
  } else {
    console.error("usage: node tools/contract.mjs write|check");
    process.exit(2);
  }
}
