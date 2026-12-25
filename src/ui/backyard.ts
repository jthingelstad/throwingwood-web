import { seatLabel } from "./bot-words.ts";
// The Backyard lobby (Throwing Wood 3.0 polish; the Backyard and Pickers boards, Jamie
// 2026-12-11): your own pitch, on this device, you and bots. It takes the place of the
// Play a bot card: BACK, the scene with CHANGE SCENE, Team A (you, your throw, your bot
// teammates, + Add a bot), Team B (its bots, each with LEVEL), SIDES, the "This game"
// line with OPTIONS, and PLAY. The lineup is src/game/backyard.ts; the match is
// src/main.ts startSolo's.
//
// Its sheets are the Pickers board's: Change scene (the nine tiles, Done), Add a bot and
// a bot's Level (the three bots with a line each, the last pick ticked, Cancel), Your
// throw (Easy, Standard, Hard, for this game) and This game (first turns, raising, wind,
// throw for first, Done). A wide screen shows This game's rows open, as the lobby does.
//
// The test ids the Play a bot card had stay where they still mean the same thing:
// options (the lobby), start (PLAY), solo-home (BACK), solo-scene (the scene, its
// -name and -change), solo-opt-<key> (an option row), solo-opt-throw (your throw's).
import { sentence, wordRows, wordTable } from "../game/translate.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button } from "./dom.ts";
import { segBar } from "./seg.ts";
import { avatarImg, botImg, faceImg } from "./art.ts";
import { openScenePicker, sceneThumb, SCENE_TEXT } from "./scene-tiles.ts";
import { THROWS, THROW_NOTE } from "../game/throw-level.ts";
import { WIDE_QUERY } from "./wide.ts";
import {
  SIDES,
  addBot,
  addSide,
  canAdd,
  keptLineup,
  lineupOf,
  seatNames,
  setBot,
  withSides,
} from "../game/backyard.ts";

export const BACKYARD_WORDS = Object.freeze(
  wordTable({
    title: "Backyard",
    back: "Back",
    changeScene: "Change scene",
    teamA: "Team A",
    teamB: "Team B",
    you: "You",
    level: "Level",
    addBot: "Add a bot",
    sides: "Sides",
    sidesChoice: (n: any) => sentence`${n} v ${n}`,
    thisGame: "This game",
    options: "Options",
    play: "Play",
    done: "Done",
    cancel: "Cancel",
    yourThrow: "Your throw",
    throwNote: sentence`${THROW_NOTE} This game only.`,
    raise: (v: string) => sentence`raise ${v.toLowerCase()}`,
    wind: (v: string) => sentence`wind ${v.toLowerCase()}`,
  }),
);

// The three bots, as the Add a bot sheet says them (the Pickers board).
export const BOT_ROWS = Object.freeze(
  wordRows(
    [
      [
        "beginner",
        "Beginner Bot",
        "Tosses its kubbs and misses plenty. Good for learning.",
      ],
      [
        "club",
        "Club Bot",
        "Hits its share and drops its kubbs in loose groups.",
      ],
      ["pro", "Pro Bot", "Rarely misses. Drops tight groups. Bring your best."],
    ],
    [1, 2],
  ),
);

// The Pickers board's words for the option rows, over the engine's labels.
const OPTION_LABEL = wordTable({
  opening: "First turns",
  raising: "Raise kubbs",
  wind: "Wind",
  togo: "Throw for first",
  stacking: "Kubb Stacking",
});
const OPTION_NOTE = wordTable({
  opening: "The first team throws 2 batons, the next 4, then 6 each.",
  togo: "A throw at the king picks who goes first.",
  // Jamie's words for the setting (2026-12-20)
  stacking:
    "When thrown kubbs touch in the opposing half, stand them together as a stack where they landed, making them easier to knock down.",
});
const OPTION_KEYS = ["opening", "raising", "wind", "togo", "stacking"];
// The engine's togo row says on/off; the board says On / Off
const word = (choices: any[], v: any) =>
  choices?.find(([c]) => c === v)?.[1] ?? v;

// A sheet from the foot (the Pickers board: paper, a kicker and a title, one quiet
// button at the top right). Modal over `root`; Escape and a press outside close it.
export function openPickSheet(
  root: any,
  {
    kicker,
    title,
    quiet,
    body,
    test,
  }: { kicker?: any; title?: any; quiet?: any; body?: any; test?: any },
) {
  const opener = document.activeElement as HTMLElement;
  const titleId = `${test}-title`;
  const quieted = [...root.children].filter((el) => !el.inert);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove();
    for (const el of quieted) el.inert = false;
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  };
  const sheet = h(
    "div.pick-sheet",
    {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
      "data-test": test,
    },
    h(
      "div.pick-sheet-head",
      h("span.pick-sheet-kicker", kicker ?? ""),
      button(quiet, close, "quiet", { "data-test": `${test}-close` }),
    ),
    h("h2.display.pick-sheet-title", { id: titleId }, title),
    body,
  );
  const scrim = h("div.scrim.pick-sheet-scrim", sheet);
  scrim.addEventListener("keydown", (e: any) => {
    if (!keyNamed("back", e)) return;
    e.stopPropagation();
    close();
  });
  scrim.addEventListener("pointerdown", (e: any) => {
    if (e.target === scrim) close();
  });
  root.append(scrim);
  for (const el of quieted) el.inert = true;
  requestAnimationFrame(() =>
    sheet
      .querySelector('[aria-checked="true"], button')
      ?.focus({ preventScroll: true }),
  );
  return close;
}

// The rows of a choice sheet: a picture, the name and a line, and a tick on `value`.
// One tap picks and closes.
function choiceRows({
  rows,
  value,
  onPick,
  test,
  face = null,
}: {
  rows?: any;
  value?: any;
  onPick?: any;
  test?: any;
  face?: any;
}) {
  return h(
    "div.choice-rows",
    { role: "radiogroup" },
    rows.map(([v, name, text]: any[]) =>
      h(
        "button.choice-row",
        {
          type: "button",
          role: "radio",
          "aria-checked": String(v === value),
          "data-value": v,
          "data-test": `${test}-${v}`,
          onclick: () => onPick(v),
        },
        face ? face(v) : null,
        h(
          "span.choice-text",
          h("b", name),
          text ? h("span.choice-line", text) : null,
        ),
        h(
          "span.choice-tick",
          { "aria-hidden": "true" },
          v === value ? "✓" : "",
        ),
      ),
    ),
  );
}

// The Backyard lobby in `cards` (src/ui/cards.ts Cards): returns close().
// saved: the kept options (soloSaved), card: the engine's rows for its scene
// (soloCard), sceneRow: its Scene row; you: { name, king } (king null for a guest),
// onYou(f): f(you) when it changes;
// throwLevel: the device's throw, this game's to start; onStart(o) plays.
export function openBackyard(
  cards: any,
  {
    saved,
    rowsFor,
    you,
    onYou = null,
    throwLevel,
    takesThrow = true,
    home = null,
    game = null,
    onScene = null,
    onStart,
    keep,
  }: {
    saved?: any;
    rowsFor?: any;
    you?: any;
    onYou?: any;
    throwLevel?: any;
    takesThrow?: boolean;
    home?: any;
    game?: any;
    onScene?: any;
    onStart?: any;
    keep?: any;
  },
) {
  const W = BACKYARD_WORDS;
  const root = cards.root;
  const values: Record<string, any> = { ...saved };
  let card = rowsFor(values.scene);
  let lineup = lineupOf(values);
  let lastPick = lineup.B[0];
  let throwNow = throwLevel;
  const layout = globalThis.matchMedia?.(WIDE_QUERY);
  const sceneRow = () => card.rows.find(([k]: any[]) => k === "scene");
  const sceneName = (v: any) => word(sceneRow()?.[2], v);

  // the head: BACK, the scene's picture with Backyard and its name, CHANGE SCENE
  const place = h("div.by-place", {
    "data-test": "solo-scene",
    "data-scene": values.scene,
  });
  const drawPlace = () => {
    place.dataset.scene = values.scene;
    place.replaceChildren(
      sceneThumb(game, values.scene),
      h(
        "div.by-place-text",
        h("h2.display.by-title", W.title),
        h(
          "span.by-scene-name",
          { "data-test": "solo-scene-name" },
          sceneName(values.scene),
        ),
      ),
    );
  };
  const pickScene = (v: any) => {
    if (v === values.scene) return;
    values.scene = v;
    card = rowsFor(v);
    Object.assign(values, card.through(values));
    drawPlace();
    drawOptions();
    onScene?.(v);
  };
  const openScene = () => {
    // the one scene picker (openScenePicker): the nine three by three as on Make a
    // pitch; a tap shows the scene at once, DONE keeps it, the scrim or Escape puts the
    // scene it opened on back
    const was = values.scene;
    return openScenePicker(root, {
      choices: sceneRow()[2],
      value: was,
      game,
      go: () => SCENE_TEXT.done,
      test: "solo-scene-picker",
      onPreview: (v: any) => pickScene(v),
      onPick: (v: any) => pickScene(v),
      onClose: (ok: any) => {
        if (!ok) pickScene(was);
      },
    });
  };
  const head = h(
    "div.by-head",
    home
      ? button(W.back, () => home(), "quiet by-back", {
          "data-test": "solo-home",
        })
      : null,
    h(
      "div.by-head-row",
      place,
      button(W.changeScene, openScene, "by-change", {
        "data-test": "solo-scene-change",
        "aria-haspopup": "dialog",
      }),
    ),
  );
  drawPlace();

  // the teams
  const teamsBox = h("div.by-teams");
  const sideSeg = segBar({
    choices: SIDES.map((n) => [String(n), W.sidesChoice(n)]),
    value: String(lineup.sides),
    key: "sides",
    labelledBy: "by-label-sides",
    onPick: (v: any) => {
      lineup = withSides(lineup, Number(v));
      drawTeams();
    },
  });
  const botSheet = ({
    kicker,
    title,
    value,
    onPick,
    test,
  }: {
    kicker?: any;
    title?: any;
    value?: any;
    onPick?: any;
    test?: any;
  }) => {
    let close: any;
    close = openPickSheet(root, {
      kicker,
      title,
      quiet: W.cancel,
      body: choiceRows({
        rows: BOT_ROWS,
        value,
        test,
        face: (v: any) => botImg(v, 40),
        onPick: (v: any) => {
          lastPick = v;
          onPick(v);
          close();
        },
      }),
      test,
    });
  };
  const throwSheet = () => {
    let close: any;
    close = openPickSheet(root, {
      kicker: you.name,
      title: W.yourThrow,
      quiet: W.cancel,
      body: h(
        "div",
        { "data-test": "solo-opt-throw" },
        choiceRows({
          rows: THROWS.map(([v, label]) => [v, label, null]),
          value: throwNow,
          test: "by-throw-pick",
          onPick: (v: any) => {
            throwNow = v;
            drawTeams();
            close();
          },
        }),
        h("p.pick-sheet-line", W.throwNote),
      ),
      test: "by-throw-sheet",
    });
  };
  const youFace = () => {
    const img = you.king ? avatarImg(you.king, 32) : faceImg(null, 32);
    img.classList.add("face");
    img.setAttribute("aria-hidden", "true");
    return img;
  };
  const seatRow = (side: string, i: number, name: string, level: any) =>
    h(
      "li.by-seat",
      { "data-test": `by-seat-${side}${i + 1}`, "data-level": level },
      botImg(level, 32),
      h("span.by-seat-name", name),
      button(
        W.level,
        () =>
          botSheet({
            kicker: side === "A" ? W.teamA : W.teamB,
            title: name,
            value: level,
            test: "by-level",
            onPick: (v: string) => {
              lineup = setBot(lineup, side, i, v);
              drawTeams();
            },
          }),
        "quiet by-seat-act",
        {
          "data-test": `by-level-${side}${i + 1}`,
          "aria-label": `${W.level}, ${name}`,
        },
      ),
    );
  const drawTeams = () => {
    const names = seatNames(lineup);
    for (const side of ["A", "B"])
      (names as Record<string, any>)[side] = (names as Record<string, any>)[
        side
      ].map(seatLabel);
    const youRow = h(
      "li.by-seat.by-you",
      { "data-test": "by-you" },
      youFace(),
      h("span.by-seat-name", { "data-test": "by-you-name" }, you.name),
      h("span.by-seat-you", W.you),
      takesThrow
        ? button(word(THROWS, throwNow), throwSheet, "quiet by-seat-act", {
            "data-test": "by-throw",
            "aria-label": `${W.yourThrow}, ${word(THROWS, throwNow)}`,
            "aria-haspopup": "dialog",
          })
        : null,
    );
    const add = canAdd(lineup)
      ? h(
          "li.by-seat.by-add-row",
          h(
            "button.by-add",
            {
              type: "button",
              "data-test": "by-add",
              "aria-haspopup": "dialog",
              onclick: () =>
                botSheet({
                  kicker: addSide(lineup) === "A" ? W.teamA : W.teamB,
                  title: W.addBot,
                  value: lastPick,
                  test: "by-add-pick",
                  onPick: (v: string) => {
                    lineup = addBot(lineup, v);
                    drawTeams();
                  },
                }),
            },
            h("span.by-add-ring", { "aria-hidden": "true" }, "+"),
            h("span.by-add-text", W.addBot),
          ),
        )
      : null;
    const team = (side: string, label: any, rows: any[]) =>
      h(
        `section.by-team.by-team-${side.toLowerCase()}`,
        { "data-test": `by-team-${side}`, "aria-label": label },
        h("div.by-team-head", h("span.display", label)),
        h("ul.by-team-seats", rows),
      );
    teamsBox.replaceChildren(
      team("A", W.teamA, [
        youRow,
        ...lineup.A.map((v: any, i: number) => seatRow("A", i, names.A[i], v)),
        add,
      ]),
      team(
        "B",
        W.teamB,
        lineup.B.map((v: any, i: number) => seatRow("B", i, names.B[i], v)),
      ),
    );
    // SIDES shows the count when the teams are even at one of its four (the bar's own
    // choice, so its arrow keys move on from it); teams one apart, or a count between
    // them (ADD A BOT grew a side to 4 or 5), check none, and the next choice up from
    // the bigger team keeps the Tab stop
    const even = lineup.A.length + 1 === lineup.B.length;
    sideSeg.set(even ? String(lineup.sides) : "");
    if (!even || !SIDES.includes(lineup.sides)) {
      const up = SIDES.find((n) => n >= lineup.sides) ?? SIDES.at(-1);
      const b = sideSeg.el.querySelector(`[data-value="${up}"]`);
      if (b) b.tabIndex = 0;
    }
  };
  drawTeams();
  const sidesEl = h(
    "div.opt.by-sides",
    { "data-test": "by-sides" },
    h("span.opt-label", { id: "by-label-sides" }, W.sides),
    sideSeg.el,
  );

  // This game: one line and OPTIONS (narrow), or the rows open (wide)
  const optionRowsEl = () =>
    OPTION_KEYS.map((key) => card.rows.find(([k]: any[]) => k === key))
      .filter(Boolean)
      .map(([key, label, choices]) => {
        const id = `solo-label-${key}`;
        const seg = segBar({
          choices,
          value: values[key],
          key,
          labelledBy: id,
          onPick: (v: any) => {
            values[key] = v;
            drawLine();
          },
        });
        return h(
          "div.opt",
          { "data-test": `solo-opt-${key}` },
          h("span.opt-label", { id }, OPTION_LABEL[key] ?? label),
          seg.el,
          OPTION_NOTE[key] ? h("p.opt-note", OPTION_NOTE[key]) : null,
        );
      });
  const gameLine = h("span.by-game-line", { "data-test": "by-game-line" });
  const drawLine = () => {
    const rows = Object.fromEntries(card.rows.map(([k, , c]: any[]) => [k, c]));
    gameLine.textContent = [
      word(rows.opening, values.opening),
      W.raise(word(rows.raising, values.raising)),
      W.wind(word(rows.wind, values.wind)),
    ].join(" · ");
  };
  const gameEl = h("div.by-game");
  const optionsButton = button(W.options, openOptions, "quiet by-game-open", {
    "data-test": "by-options",
    "aria-haspopup": "dialog",
  });
  let closeOptions: any = null;
  function openOptions() {
    closeOptions = openPickSheet(root, {
      kicker: W.title,
      title: W.thisGame,
      quiet: W.done,
      body: h("div.opt-rows", optionRowsEl()),
      test: "by-options-sheet",
    });
  }
  function drawOptions() {
    const wide = !!layout?.matches;
    const sheet = root.querySelector('[data-test="by-options-sheet"]');
    const focused = sheet || gameEl.contains(document.activeElement);
    const key =
      document.activeElement?.closest<HTMLElement>(".seg")?.dataset.key;
    if (sheet) closeOptions?.();
    drawLine();
    el.classList.toggle("by-wide", wide);
    gameEl.classList.toggle("open", wide);
    const label = h("span.opt-label", W.thisGame);
    if (wide)
      gameEl.replaceChildren(label, h("div.by-options", optionRowsEl()));
    else gameEl.replaceChildren(label, gameLine, optionsButton);
    if (focused) {
      const target = wide
        ? gameEl.querySelector(
            `.seg[data-key="${key ?? "opening"}"] [aria-checked=true]`,
          )
        : optionsButton;
      target?.focus({ preventScroll: true });
    }
  }

  const start = () => {
    const o = {
      ...values,
      ...card.through(values),
      ...keptLineup(lineup),
    };
    // the options and the lineup are kept for the next time; the throw is this game's
    keep(o);
    close();
    onStart({ ...o, lineup, throw: throwNow });
  };
  const el = h(
    "div.backyard",
    { "data-test": "options" },
    head,
    h("div.by-body", teamsBox, h("div.by-side", sidesEl, gameEl)),
    button(W.play, start, "go by-play", {
      "data-default": true,
      "data-test": "start",
    }),
  );
  drawOptions();
  layout?.addEventListener?.("change", drawOptions);
  const close = cards.show(el, null, {
    onClose: () => layout?.removeEventListener?.("change", drawOptions),
  });
  el.parentElement?.classList.add("backyard-scrim");
  // the profile (or the device's name) changed while the lobby is up
  onYou?.((y: any) => {
    you = y;
    drawTeams();
  });
  return close;
}
